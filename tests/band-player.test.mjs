// Проигрыватель оркестра: загрузка записей, выбор ближайшей ноты, журнал для микрофона, отмена (app/js/audio/band.js, synth.sample).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createBand } from '../app/js/audio/band.js';
import { createSynth } from '../app/js/audio/synth.js';
import { midiToFreq } from '../app/js/core/notes.js';

const MAP = { v: 1, bass: { sustain: false, notes: [{ midi: 36, file: 'b36' }, { midi: 41, file: 'b41' }] }, violin: { sustain: true, notes: [{ midi: 74, file: 'v74' }] }, drums: { kick: 'k', snare: 's', triangle: 't' } };
const SR = 1000;
function make({ fail = () => false, quiet = 20 } = {}) {
  const got = [], srcs = [], log = [];
  const param = () => ({ value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, cancelScheduledValues() {} });
  const node = (x = {}) => ({ connect: (n) => n, disconnect() {}, ...x });
  const ctx = { currentTime: 5, sampleRate: SR, destination: node(), createGain: () => node({ gain: param() }), createDynamicsCompressor: () => node({ threshold: param(), knee: param(), ratio: param(), attack: param(), release: param() }),
    createBufferSource: () => { const s = node({ playbackRate: { value: 1 }, buffer: null, stops: [], start: (w, off) => { s.at = w; s.off = off; }, stop: (w) => s.stops.push(w), addEventListener() {} }); srcs.push(s); return s; },
    decodeAudioData: async (b) => { const d = new Float32Array(2000); for (let i = quiet; i < 2000; i++) d[i] = 0.5; return { duration: 2, sampleRate: SR, length: 2000, name: b.name, getChannelData: () => d }; } };
  const playlog = { note: (...a) => log.push(a) }, synth = createSynth(ctx, { output: node(), playlog });
  const band = createBand({ ctx, synth, playlog, getJson: async () => MAP, getBytes: async (u) => { got.push(u); if (fail(u)) throw new Error('нет сети'); return { name: u }; } });
  return { band, synth, got, srcs, log };
}
test('до загрузки музыканта нет; после — играет ближайшей записью с верной скоростью', async () => {
  const t = make(); assert.equal(t.band.has('bass'), false); assert.equal(t.band.play({ inst: 'bass', midi: 38, when: 6, dur: 1 }), false); assert.equal(t.srcs.length, 0);
  const ready = await t.band.load(['bass']); assert.deepEqual([...ready], ['bass']); assert.equal(t.band.play({ inst: 'bass', midi: 38, when: 6, dur: 1 }), true);
  const s = t.srcs[0]; assert.match(s.buffer.name, /b36$/); assert.ok(Math.abs(s.playbackRate.value - 2 ** (2 / 12)) < 1e-9); assert.equal(s.at, 6); t.band.play({ inst: 'bass', midi: 39, when: 6, dur: 1 }); assert.match(t.srcs[1].buffer.name, /b41$/);
});
test('тишина в начале записи срезана: нота звучит точно на долю', async () => {
  const t = make({ quiet: 37 }); await t.band.load(['drums']); t.band.play({ inst: 'drums', hit: 'kick', when: 7 }); assert.ok(Math.abs(t.srcs[0].off - 0.037) < 0.003, String(t.srcs[0].off));
});
test('повторная загрузка ничего не качает, одновременные — качают один раз', async () => {
  const t = make(); await Promise.all([t.band.load(['bass', 'drums']), t.band.load(['bass'])]); await t.band.load(['drums']); assert.equal(t.got.length, 5); assert.equal(new Set(t.got).size, 5);
});
test('запись не загрузилась: музыканта нет, остальные играют; потом можно попробовать снова', async () => {
  let broken = true; const t = make({ fail: (u) => broken && /b41$/.test(u) }); const r = await t.band.load(['bass', 'violin']); assert.deepEqual([...r], ['violin']); assert.equal(t.band.has('bass'), false);
  broken = false; assert.deepEqual([...await t.band.load(['bass'])], ['bass']); assert.deepEqual([...await t.band.load(['tuba'])], []);
});
test('нота записана в журнал для микрофона, удар барабана — нет; незнакомый удар не звучит', async () => {
  const t = make(); await t.band.load(['bass', 'drums']); t.band.play({ inst: 'bass', midi: 41, when: 6, dur: 0.5 }); assert.equal(t.log.length, 1); assert.deepEqual(t.log[0].slice(0, 3), [midiToFreq(41), 6, 0.5]);
  t.band.play({ inst: 'drums', hit: 'snare', when: 6 }); assert.equal(t.log.length, 1); assert.equal(t.band.play({ inst: 'drums', hit: 'gong', when: 6 }), false);
});
test('долгая нота не длиннее записи; «Стоп» обрывает и музыкантов', async () => {
  const t = make(); await t.band.load(['violin']); t.band.play({ inst: 'violin', midi: 74, when: 6, dur: 99 }); assert.ok(t.srcs[0].stops[0] <= 6 + 2.01); t.synth.cancel(); assert.equal(t.srcs[0].stops.length, 2);
});
test('треугольник звенит как нота: он в журнале для микрофона', async () => {
  const t = make(); await t.band.load(['drums']); t.band.play({ inst: 'drums', hit: 'triangle', when: 6 }); assert.equal(t.log.length, 1); assert.ok(Math.abs(t.log[0][0] - midiToFreq(77)) < 1);
});
