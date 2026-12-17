// Длительности и приёмы на дорожке песни (app/js/ui/scene/notation.js, core/song.js, core/judge.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { glyphOf, beams, createNotation } from '../app/js/ui/scene/notation.js';
import { loadSong, timeline, scoredEvents } from '../app/js/core/song.js';
import { judgePass, createWaitLogic, loopTimeline, songFingers } from '../app/js/steps/song-logic.js';
import { missedNow } from '../app/js/ui/scene/logic.js';
import { SPACE } from '../app/js/ui/scene/theme.js';
import { midiToFreq, sfToMidi } from '../app/js/core/notes.js';
import { fakeCanvas } from './fixtures/fake-canvas.mjs';

const f = (sf) => midiToFreq(sfToMidi(sf));
const song = (bar, extra = {}) => ({ id: 'x', title: 'x', meter: [4, 4], tempo: { green: 60, yellow: 60, red: 60 }, form: [0], chords: [], accompaniment: {}, pickup: false, bars: { green: [bar], yellow: [bar], red: [bar] }, ...extra });
const TECH = [{ sf: '2-1', d: 0.5 }, { sf: '2-3', d: 0.5, tech: 'h' }, { sf: '2-1', d: 1, tech: 'p' }, { rest: true, d: 1 }, { sf: '1-3', d: 1, tech: 'b', semis: 2 }];

test('значки по длительности', () => assert.deepEqual([4, 3, 2, 1.5, 1, 0.5, 0.25].map(glyphOf), ['whole', 'half.', 'half', 'quarter.', 'quarter', 'eighth', 'sixteenth']));
test('нестандартная длительность — ближайший значок, который не длиннее', () => assert.deepEqual([0.75, 2.5, 5, 0.1].map(glyphOf), ['eighth', 'half', 'whole', 'sixteenth']));
test('две восьмые одной доли под общей перекладиной, через долю — нет', () => {
  const ev = (beat, durBeats) => ({ beat, durBeats });
  assert.deepEqual(beams([ev(4, 0.5), ev(4.5, 0.5), ev(5, 1), ev(6, 0.5), ev(6.5, 0.5)]), [[0, 1], [3, 4]]);
  assert.deepEqual(beams([ev(4, 1), ev(5, 1.5), ev(6.5, 0.5), ev(7, 0.5), ev(7.5, 0.5)]), [[3, 4]]);
  assert.deepEqual(beams([ev(4.5, 0.5), ev(5, 0.5)]), []);
});
test('шкала песни несёт приёмы и паузы', () => {
  const tl = timeline(loadSong(song(TECH)), 'green');
  assert.deepEqual(tl.events.map((e) => [e.tech ?? null, e.semis ?? null]), [[null, null], ['h', null], ['p', null], ['b', 2]]); assert.deepEqual(tl.rests, [{ beat: 6, durBeats: 1 }]);
  const two = loopTimeline(tl, 2); assert.deepEqual(two.rests.map((r) => r.beat), [6, 10]); assert.equal(scoredEvents(tl.events).length, 1);
});
test('ошибки в приёмах названы', () => {
  const bad = (n) => () => loadSong(song([{ sf: '2-1', d: 1 }, n, { sf: '1-0', d: 2 }]));
  assert.throws(bad({ sf: '2-3', d: 1, tech: 'x' }), /приём/); assert.throws(bad({ sf: '1-3', d: 1, tech: 'h' }), /струн/); assert.throws(bad({ sf: '2-0', d: 1, tech: 'h' }), /выше/); assert.throws(bad({ sf: '2-3', d: 1, tech: 'p' }), /ниже/); assert.throws(bad({ sf: '2-3', d: 1, tech: 'b', semis: 5 }), /подтяж/);
});
test('нота с приёмом не идёт в ошибки и в знаменатель, но услышанная засчитана', () => {
  const { events, countInBeats } = timeline(loadSong(song(TECH)), 'green'), at = (b) => b * 1000, o = { msPerBeat: 1000, startMs: 0, countInBeats, latencyMs: 0, known: true };
  for (const strict of [false, true]) {
    const only = judgePass(events, [{ tMs: at(4), freq: f('2-1') }], { ...o, strict }).verdict; assert.equal(only.accuracy, 1); assert.deepEqual(only.results, ['hit', null, null, null]);
    const heard = judgePass(events, [{ tMs: at(4), freq: f('2-1') }, { tMs: at(4.5), freq: f('2-3') }], { ...o, strict }).verdict; assert.deepEqual(heard.results, ['hit', 'hit', null, null]); assert.equal(heard.accuracy, 1);
    const wrong = judgePass(events, [{ tMs: at(4), freq: f('2-1') }, { tMs: at(7), freq: f('3-0') }], { ...o, strict }).verdict; assert.equal(wrong.results[3], null); assert.equal(wrong.accuracy, 1);
    assert.equal(judgePass(events, [], { ...o, strict }).verdict.accuracy, 0);
  }
  assert.deepEqual(missedNow({ events, marked: new Set(), beatNow: 20, msPerBeat: 1000, windowMs: 180, latencyMs: 0 }), [0]);
});
test('«Жду»: приёмы без щипка пропускаются, их звук — не ошибка, подтяжку ждём', () => {
  const w = createWaitLogic(timeline(loadSong(song(TECH)), 'green').events); assert.equal(w.feed(f('2-1')).kind, 'hit'); assert.equal(w.index(), 3);
  assert.equal(w.feed(f('2-3')).kind, 'ignored'); assert.equal(w.feed(f('3-0')).kind, 'wrong'); assert.equal(w.feed(f('1-3')).kind, 'hit'); assert.equal(w.isDone(), true);
});
test('надписи приёмов: H, P, «½» и «1 тон»', () => {
  const c = fakeCanvas(), n = createNotation(SPACE), a = { x: 10, y: 50 }, b = { x: 90, y: 50 };
  n.slur(c.ctx, a, b, 20, 'h'); n.slur(c.ctx, a, b, 20, 'p'); n.bend(c.ctx, b, 20, 1); n.bend(c.ctx, b, 20, 2); assert.deepEqual(c.texts.map((t) => t.t), ['H', 'P', '½', '1 тон']);
  for (const g of ['whole', 'half.', 'half', 'quarter.', 'quarter', 'eighth', 'sixteenth']) { n.glyph(c.ctx, g, 20, 20, 24); n.rest(c.ctx, g, 20, 20, 24); }
});
test('все песни игры: каждая длительность имеет значок, каждая — проходит загрузку', () => {
  for (const file of readdirSync('app/content/songs')) { const s = loadSong(JSON.parse(readFileSync(`app/content/songs/${file}`, 'utf8'))); for (const level of Object.keys(s.bars)) for (const e of timeline(s, level).events) assert.ok(glyphOf(e.durBeats), file); }
});
test('у молоточка и сдёргивания нет пальца правой руки, и чередование i–m они не сбивают', () => {
  const { events } = timeline(loadSong(song([{ sf: '1-0', d: 1 }, { sf: '1-1', d: 0.5, tech: 'h' }, { sf: '1-0', d: 0.5, tech: 'p' }, { sf: '1-1', d: 1 }, { sf: '1-3', d: 1, tech: 'b', semis: 1 }])), 'green');
  assert.deepEqual(songFingers(events, { 1: 'im' }), ['i', null, null, 'm', 'i']);
});
