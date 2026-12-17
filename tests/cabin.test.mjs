// Каюта: Аккордий отвечает нотам, уход за ним — звуками гитары (app/js/ui/cabin.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fakeDom, findAll, textOf, byLabel } from './fixtures/fake-dom.mjs';
import { midiToFreq, sfToMidi } from '../app/js/core/notes.js';
import { emptyState } from '../app/js/store/progress.js';
import { careToday } from '../app/js/core/ship.js';

const common = JSON.parse(readFileSync('app/content/common.json', 'utf8')), D = '2026-12-17', tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 3000) => { const t = performance.now(); while (!fn()) { if (performance.now() - t > ms) throw new Error(`не дождались: ${fn}`); await tick(3); } };
async function open(mode, { mic = 'ok', notes = ['1-0', '2-0', '2-1', '3-0', '1-3'] } = {}) {
  fakeDom(); let st = emptyState(); const subs = [], log = { jumps: [], poses: [], said: [], go: [], listening: [] };
  const app = { silent: true, dev: false, today: () => D, content: { common }, progress: { get: () => st, update: (f) => { st = f(st); } }, mic: { state: mic, on: (t, f) => { subs.push(f); return () => subs.splice(subs.indexOf(f), 1); }, listening: (v) => log.listening.push(v), mute() {}, unmute() {} },
    audio: { synth: { chime: () => {}, cancel() {} } }, akkordiy: { talking: false, pose: (p) => log.poses.push(p), say: async (l) => { log.said.push(l.id); }, jump: (k) => log.jumps.push(k), clear() {} } };
  const { cabinGame } = await import('../app/js/ui/cabin.js'); const el = document.createElement('section'), ac = new AbortController();
  const p = cabinGame(el, { mode, notes }, app, { signal: ac.signal, go: (...a) => log.go.push(a), pause: 5, rnd: () => 0 });
  return { el, p, log, subs, app, text: () => textOf(el), play: (sf) => subs.forEach((f) => f({ freq: midiToFreq(sfToMidi(sf)), tMs: performance.now() })), freq: (f) => subs.forEach((x) => x({ freq: f, tMs: 0 })), ask: () => findAll(el, (e) => e.dataset?.ask)[0]?.dataset.ask, st: () => st, leave: () => ac.abort() };
}
test('«Играй нотами»: выше нота — выше прыжок, нота подписана; шум без высоты не двигает', async () => {
  const t = await open('play'); await tick(); t.play('3-0'); assert.match(t.text(), /Соль/i); t.play('1-3'); assert.ok(t.log.jumps[1] > t.log.jumps[0] && t.log.jumps.every((k) => k >= 0 && k <= 1)); t.freq(null); assert.equal(t.log.jumps.length, 2); byLabel(t.el, 'В каюту').click(); assert.deepEqual(t.log.go, [['home', { room: 'cabin' }]]); t.leave(); assert.equal(t.subs.length, 0);
});
test('уход: засчитана только названная нота, октава не важна, ошибка ничего не отнимает; пять нот — готово на сегодня', async () => {
  const t = await open('feed'); await until(t.ask); const done = () => findAll(t.el, (e) => e.dataset?.got)[0].dataset.got;
  const first = t.ask(); t.play(first === '1-0' ? '2-1' : '1-0'); assert.equal(done(), '0'); t.play(first); await until(() => done() === '1'); t.play(first === '1-0' ? '2-1' : '1-0'); assert.equal(done(), '1');
  for (let i = 0; i < 12 && done() !== '5'; i++) { const a = t.ask(), n = Number(done()); t.play(a); await until(() => Number(done()) > n || t.ask() !== a); await tick(8); } assert.equal(done(), '5'); await t.p; assert.deepEqual([...careToday(t.st(), D)], ['feed']); assert.deepEqual(t.log.go.at(-1), ['home', { room: 'cabin' }]); t.leave();
});
test('после второй ошибки видно, где нота живёт; на новой ноте подсказки снова нет', async () => {
  const t = await open('wash'); await until(t.ask); const a = t.ask(), bad = a === '1-0' ? '2-1' : '1-0'; assert.equal(/струна/.test(t.text()), false); t.play(bad); t.play(bad); assert.match(t.text(), /струна/); t.play(a); await until(() => t.ask() !== a); assert.equal(/струна/.test(t.text()), false); t.leave();
});
test('одна и та же нота дважды подряд не просится', async () => { const t = await open('sleep', { notes: ['1-0', '2-1'] }); await until(t.ask); let prev = t.ask(); for (let i = 0; i < 3; i++) { t.play(prev); await until(() => t.ask() !== prev); prev = t.ask(); await tick(8); } t.leave(); });
test('без микрофона — объяснение и кнопка назад, ничего не засчитано', async () => { const t = await open('feed', { mic: 'denied' }); await tick(); assert.match(t.text(), /микрофон/i); byLabel(t.el, 'В каюту').click(); assert.equal(t.log.go.length, 1); assert.equal(careToday(t.st(), D).size, 0); t.leave(); });
test('ушли посреди ухода — не засчитано, звук и микрофон отпущены', async () => { const t = await open('feed'); await until(t.ask); t.play(t.ask()); t.leave(); await tick(30); assert.equal(t.subs.length, 0); assert.equal(careToday(t.st(), D).size, 0); assert.equal(t.log.listening.at(-1), false); assert.equal(t.log.go.length, 0); });
