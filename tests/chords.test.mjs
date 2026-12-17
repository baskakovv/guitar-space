// Лёгкие аккорды на трёх тонких струнах (app/js/core/chords.js, app/js/core/chroma.js, app/js/steps/chord.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EASY_CHORDS, OPEN_SHAPE, createChordDrill, judgeStrum, chordMidis, MAX_WRONG } from '../app/js/core/chords.js';
import { midiToFreq, midiToName, sfToMidi } from '../app/js/core/notes.js';
import { renderPluck } from '../app/js/audio/synth.js';
import { fakeDom, findAll, byLabel, textOf } from './fixtures/fake-dom.mjs';
import { emptyState } from '../app/js/store/progress.js';

const SR = 48000, f = (sf) => midiToFreq(sfToMidi(sf));
/** Удар по струнам так, как его снимет микрофон через 200 мс: кадр 4096 отсчётов. */
function strumFrame(sfs, seed = 1) {
  let x = seed * 7919; const rnd = () => { x = (x * 1103515245 + 12345) % 2147483648; return x / 2147483648; };
  const out = new Float32Array(9600);
  sfs.forEach((sf, i) => { const p = renderPluck(f(sf), SR, 0.25), at = Math.floor(i * 0.018 * SR), g = (0.55 + rnd() * 0.45) * 0.3; for (let k = at; k < out.length; k++) out[k] += p[k - at] * g; });
  for (let k = 0; k < out.length; k++) out[k] += (rnd() - 0.5) * 0.004;
  return { buf: out.slice(-4096), rate: SR };
}
// щипок начинается с шума: делаем его одинаковым от запуска к запуску, иначе проверка порога мигает
{ let x = 20261217; Math.random = () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return (x >>> 0) / 4294967296; }; }
test('состав аккордов', () => {
  const names = (c) => chordMidis(c).map((m) => midiToName(m).letter).join(' ');
  assert.deepEqual(Object.fromEntries(Object.keys(EASY_CHORDS).map((c) => [c, names(c)])), { Em: 'G B E', C: 'G C E', G7: 'G B F', Am: 'A C E', G: 'G B G' });
  for (const c of Object.values(EASY_CHORDS)) for (const [sf, finger] of Object.entries(c.fingers)) { assert.ok(c.sf.includes(sf)); assert.equal(finger, Number(sf.split('-')[1])); }
});
test('удар: свой аккорд отличается от чужого по звуку струн', () => {
  let wrong = 0, n = 0;
  for (const a of Object.keys(EASY_CHORDS)) for (const b of Object.keys(EASY_CHORDS)) {
    if (a === b) continue;
    for (let seed = 1; seed <= 20; seed++) { const frame = strumFrame(EASY_CHORDS[a].sf, seed); n += 2; if (judgeStrum({ frame, chord: a, other: b }) === 'no') wrong++; if (judgeStrum({ frame, chord: b, other: a }) === 'yes') wrong++; }
  }
  assert.ok(wrong / n <= 0.01, `${wrong} из ${n}`);
});
test('палец не прижал струну: слышно, что звенит открытая', () => {
  let caught = 0; for (let seed = 1; seed <= 10; seed++) if (judgeStrum({ frame: strumFrame(OPEN_SHAPE, seed), chord: 'C', other: 'open' }) === 'no') caught++;
  assert.ok(caught >= 9, `${caught}`);
  assert.equal(judgeStrum({ frame: strumFrame(OPEN_SHAPE, 3), chord: 'Em', other: 'open' }), 'yes', 'ми минор и есть открытые струны');
});
test('без кадра микрофона судим по ноте: своя — да, чужая — нет, общая — не уверены', () => {
  assert.equal(judgeStrum({ freq: f('2-1'), chord: 'C', other: 'Em' }), 'yes'); assert.equal(judgeStrum({ freq: f('2-0'), chord: 'C', other: 'Em' }), 'no');
  assert.equal(judgeStrum({ freq: f('3-0'), chord: 'C', other: 'Em' }), 'unsure'); assert.equal(judgeStrum({ freq: null, chord: 'C', other: 'Em' }), 'unsure');
});
test('струны — по одной от третьей к первой, неверная не двигает', () => {
  const d = createChordDrill({ chords: ['C'], parts: ['strings'] }); assert.equal(d.phase().sf, '3-0');
  assert.equal(d.feed(f('1-0')).ok, false); assert.equal(d.phase().sf, '3-0'); d.feed(f('3-0')); assert.equal(d.phase().sf, '2-1');
  assert.equal(d.feed(f('2-0')).ok, false); d.feed(f('2-1')); d.feed(f('1-0')); assert.equal(d.phase(), null); assert.ok(Math.abs(d.result() - 1 / 3) < 1e-9);
});
test('не выходит струна — после нескольких попыток идём дальше', () => { const d = createChordDrill({ chords: ['C'], parts: ['strings'] }); for (let i = 0; i < MAX_WRONG; i++) d.feed(f('1-0')); assert.equal(d.phase().sf, '2-1'); });
test('порядок: форма, струны, удар для каждого аккорда, потом смена', () => {
  const d = createChordDrill({ chords: ['Em', 'C'], parts: ['shape', 'strings', 'strum', 'change'], changes: 4 }), seen = [];
  for (let i = 0; i < 60 && d.phase(); i++) { const p = d.phase(); if (seen.at(-1) !== `${p.part}:${p.chord}`) seen.push(`${p.part}:${p.chord}`); if (p.part === 'shape') d.next(); else if (p.part === 'strings') d.feed(f(p.sf)); else d.strum('yes'); }
  assert.deepEqual(seen, ['shape:Em', 'strings:Em', 'strum:Em', 'shape:C', 'strings:C', 'strum:C', 'change:Em', 'change:C', 'change:Em', 'change:C']); assert.equal(d.result(), 1);
});
test('в смене чужой аккорд не засчитан, а неуверенный удар — засчитан', () => {
  const d = createChordDrill({ chords: ['Em', 'C'], parts: ['change'], changes: 4 }); assert.equal(d.phase().other, 'C');
  assert.equal(d.strum('no').ok, false); assert.equal(d.phase().chord, 'Em'); assert.equal(d.strum('unsure').ok, true); assert.deepEqual([d.phase().chord, d.phase().other], ['C', 'Em']);
});

const common = JSON.parse(readFileSync('app/content/common.json', 'utf8')), tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms = 4000) => { const t = performance.now(); while (!fn()) { if (performance.now() - t > ms) throw new Error(`не дождались: ${fn}`); await tick(3); } };
function setup(step, mic = 'ok') {
  const mk = fakeDom(); document.createElementNS = (_, tag) => { const e = mk(tag); e.animate = () => ({ cancel() {} }); return e; }; globalThis.requestAnimationFrame = (fn) => setTimeout(() => fn(performance.now()), 8); globalThis.cancelAnimationFrame = clearTimeout;
  let s = emptyState(), alive = true, next = null; const subs = [], cancels = [], said = [];
  const app = { dev: false, today: () => '2026-12-17', content: { common }, progress: { get: () => s, update: (u) => { s = u(s); } }, akkordiy: { talking: false }, audio: { ctx: { currentTime: 0 }, synth: { chime() {}, cancel() {}, pluck() {} } },
    mic: { state: mic, frame: () => null, on: (t, fn) => { subs.push([t, fn]); return () => subs.splice(subs.findIndex((x) => x[1] === fn), 1); }, listening() {}, mute() {}, unmute() {} } };
  const ui = { alive: () => alive, layout() {}, pose() {}, showDadTip() {}, idleHint() {}, onCancel: (fn) => cancels.push(fn), onExplain() {}, later: (ms, fn) => setTimeout(() => alive && fn(), Math.min(ms, 20)), say: async (l) => { said.push(l.id); }, setNext: () => new Promise((r) => { next = r; }) };
  return { app, ui, subs, said, stage: document.createElement('div'), step, skills: () => s.skills, waiting: () => next, cancel: () => { alive = false; cancels.forEach((c) => c()); }, play: (sf) => subs.filter(([t]) => t === 'onset').forEach(([, fn]) => fn({ freq: sf ? f(sf) : null, tMs: performance.now() - 300 })) };
}
test('шаг: поставил, проверил струны, ударил, сменил — оценка и навык', async () => {
  const t = setup({ type: 'chord', prompt: { id: 'x', text: 'x' }, chords: ['Em', 'C'], parts: ['shape', 'strings', 'strum', 'change'], changes: 4 }), { run } = await import('../app/js/steps/chord.js');
  const p = run(t.stage, t.step, t.app, t.ui), host = () => findAll(t.stage, (e) => e.className === 'ch')[0]?.dataset ?? {};
  const t0 = performance.now(); while (!t.waiting() && performance.now() - t0 < 8000) { await tick(6); const d = host(); if (d.open !== '1') continue; if (d.part === 'shape') byLabel(t.stage, 'Поставил').click(); else if (d.part === 'strings') t.play(d.sf); else t.play(EASY_CHORDS[d.chord].sf.find((x) => !EASY_CHORDS[d.chord === 'C' ? 'Em' : 'C'].sf.includes(x))); }
  assert.ok(t.waiting(), textOf(t.stage).slice(0, 80)); t.waiting()(); assert.equal((await p).score, 1); assert.deepEqual(Object.keys(t.skills()).sort(), ['c:C', 'c:Em']); t.cancel(); assert.equal(t.subs.length, 0);
});
test('шаг без микрофона: каждую часть закрывает «Получилось ✓», оценки нет', async () => {
  const t = setup({ type: 'chord', prompt: { id: 'x', text: 'x' }, chords: ['C'], parts: ['strings', 'strum'] }, 'denied'), { run } = await import('../app/js/steps/chord.js'); const p = run(t.stage, t.step, t.app, t.ui);
  const t0 = performance.now(); while (!t.waiting() && performance.now() - t0 < 5000) { await tick(6); const b = byLabel(t.stage, 'Получилось'); if (b && !b.hidden) b.click(); }
  t.waiting()(); assert.equal((await p).score, null); t.cancel();
});

// ---------- удары в песне ----------
test('удар в песне: свой аккорд узнан, чужой и пустой — нет, щелчок и хлопок не считаются', async () => {
  const { hearStrum } = await import('../app/js/core/chords.js'), { kidPlayed } = await import('../app/js/core/match.js');
  const M = Object.fromEntries(Object.keys(EASY_CHORDS).map((c) => [c, chordMidis(c)])), seq = (...c) => c.map((x, i) => ({ beat: i, midis: M[x] }));
  let good = 0, bad = 0, n = 0;
  for (let k = 1; k <= 20; k++) for (const [a, b] of [['Em', 'C'], ['C', 'Em'], ['C', 'G7'], ['Am', 'C'], ['G7', 'C'], ['C', 'Am']]) {
    const events = seq(a, b); n++;
    if (kidPlayed(hearStrum({ events, idx: 1, frame: strumFrame(EASY_CHORDS[b].sf, k) }), M[b])) good++;
    if (kidPlayed(hearStrum({ events, idx: 1, frame: strumFrame(EASY_CHORDS[a].sf, k) }), M[b])) bad++;
  }
  assert.ok(good / n >= 0.95, `свой: ${good} из ${n}`); assert.ok(bad / n <= 0.1, `прошлый аккорд вместо нового: ${bad} из ${n}`);
  const noise = (amp, dec) => ({ rate: SR, buf: Float32Array.from({ length: 4096 }, (_, i) => (Math.random() - 0.5) * amp * Math.exp(-i / dec)) });
  for (let k = 0; k < 20; k++) for (const f of [noise(0.01, 1e9), noise(0.4, 600)]) assert.equal(hearStrum({ events: seq('Em', 'C'), idx: 0, frame: f }), null);
  assert.ok(kidPlayed(hearStrum({ events: seq('Em', 'Em'), idx: 1, frame: null, freq: null }), M.Em), 'кадра нет — верим удару');
});
test('шаг: хлопок, стук и голос ударом по струнам не считаются — ни верно, ни ошибкой', async () => {
  const t = setup({ type: 'chord', prompt: { id: 'x', text: 'x' }, chords: ['Em'], parts: ['strum'] }), { run } = await import('../app/js/steps/chord.js');
  const noise = new Float32Array(4096); let z = 7; for (let i = 0; i < noise.length; i++) { z = (z * 16807) % 2147483647; noise[i] = (z / 2147483647 - 0.5) * 0.4 * Math.exp(-i / 900); }
  let frame = { buf: noise, rate: 48000 }; t.app.mic.frame = () => frame;
  const p = run(t.stage, t.step, t.app, t.ui), host = () => findAll(t.stage, (e) => e.className === 'ch')[0]?.dataset ?? {};
  await until(() => host().open === '1' && host().part === 'strum');
  for (let i = 0; i < 8; i++) { t.play(null); await tick(40); } assert.ok(!t.waiting(), 'хлопки не закрывают шаг'); assert.deepEqual(t.skills(), {});
  frame = strumFrame(EASY_CHORDS.Em.sf, 3); const t0 = performance.now(); while (!t.waiting() && performance.now() - t0 < 6000) { await tick(20); if (host().open === '1') t.play(null); }
  assert.ok(t.waiting()); t.waiting()(); assert.equal((await p).score, 1); t.cancel();
});
