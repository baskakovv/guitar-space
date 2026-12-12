import test from 'node:test';
import assert from 'node:assert/strict';
import { createMic } from '../app/js/audio/mic.js';

const SR = 44100, N = 4096;
const silence = () => new Float32Array(N);
const sine = (f, a = 0.5) => Float32Array.from({ length: N }, (_, i) => a * Math.sin((2 * Math.PI * f * i) / SR));
const flat = () => new Float32Array(N).fill(0.5); // громко, но без высоты тона

function setup({ gum, state = 'running', analyserThrows = false } = {}) {
  let frame = silence();
  let t = 0;
  let tickFn = null;
  const tracks = [{ stopped: false, stop() { this.stopped = true; } }];
  const stream = { getTracks: () => tracks };
  const analyser = { fftSize: 0, getFloatTimeDomainData: (b) => b.set(frame.subarray(0, b.length)) };
  const ctx = {
    state, sampleRate: SR,
    resume: async () => { ctx.state = 'running'; },
    createMediaStreamSource: () => { if (analyserThrows) throw new Error('boom'); return { connect() {} }; },
    createAnalyser: () => analyser,
  };
  let calls = 0;
  const md = { getUserMedia: async (c) => { calls++; md.lastConstraints = c; if (gum) throw gum; return stream; } };
  Object.defineProperty(globalThis, 'navigator', { value: { mediaDevices: md }, configurable: true, writable: true });
  const mic = createMic(ctx, { now: () => t, setInterval: (f) => { tickFn = f; return 1; } });
  const ev = { note: [], onset: [], level: [] };
  for (const k of Object.keys(ev)) mic.on(k, (e) => ev[k].push(e));
  // один кадр анализа: время t, затем буфер
  const step = (buf, dt = 30) => { t += dt; frame = buf; tickFn(); };
  return { mic, ctx, ev, step, tracks, md, get calls() { return calls; }, setT: (v) => { t = v; } };
}
const err = (name) => Object.assign(new Error(name), { name });

test('NotAllowedError / SecurityError -> denied', async () => {
  for (const n of ['NotAllowedError', 'SecurityError']) {
    const s = setup({ gum: err(n) });
    assert.equal(await s.mic.start(), 'denied');
    assert.equal(s.mic.state, 'denied');
  }
});

test('NotFoundError / other error -> unavailable', async () => {
  for (const n of ['NotFoundError', 'AbortError']) {
    assert.equal(await setup({ gum: err(n) }).mic.start(), 'unavailable');
  }
});

test('no mediaDevices -> unavailable', async () => {
  const s = setup();
  globalThis.navigator = {};
  assert.equal(await s.mic.start(), 'unavailable');
});

test('start twice: one getUserMedia, same result, mono constraints', async () => {
  const s = setup();
  const [a, b] = await Promise.all([s.mic.start(), s.mic.start()]);
  assert.equal(a, 'ok'); assert.equal(b, 'ok');
  assert.equal(await s.mic.start(), 'ok');
  assert.equal(s.calls, 1);
  assert.equal(s.md.lastConstraints.audio.channelCount, 1);
  assert.ok(s.mic.stream);
});

test('graph setup failure stops tracks and reports unavailable', async () => {
  const s = setup({ analyserThrows: true });
  assert.equal(await s.mic.start(), 'unavailable');
  assert.ok(s.tracks.every((t) => t.stopped));
});

test('attack + two stable frames -> exactly one onset at attack time', async () => {
  const s = setup(); await s.mic.start();
  s.step(silence()); s.step(silence());
  s.step(sine(110)); const attackT = 90;
  s.step(sine(110.5)); s.step(sine(110)); s.step(silence()); s.step(silence()); s.step(silence());
  assert.equal(s.ev.onset.length, 1);
  assert.equal(s.ev.onset[0].tMs, attackT);
  assert.ok(Math.abs(s.ev.onset[0].freq - 110) < 1);
  assert.ok(s.ev.note.length >= 2);
  assert.ok(s.ev.level.length >= 8);
});

test('attack without pitch -> onset freq null at >= 150 ms', async () => {
  const s = setup(); await s.mic.start();
  s.step(silence()); s.step(flat());           // атака t=60
  for (let i = 0; i < 4; i++) s.step(silence()); // t=90..180 (120 мс после атаки)
  assert.equal(s.ev.onset.length, 0);
  s.step(silence());                           // t=210: ровно 150 мс
  assert.equal(s.ev.onset.length, 1);
  assert.equal(s.ev.onset[0].freq, null);
  assert.equal(s.ev.onset[0].tMs, 60);
});

test('mute before attack -> no note/onset, level continues', async () => {
  const s = setup(); await s.mic.start();
  s.step(silence()); s.mic.mute();
  s.step(sine(110)); s.step(sine(110)); for (let i = 0; i < 6; i++) s.step(silence());
  assert.equal(s.ev.onset.length + s.ev.note.length, 0);
  assert.ok(s.ev.level.length >= 9);
});

test('mute while onset pending -> no onset, even after unmute', async () => {
  const s = setup(); await s.mic.start();
  s.step(silence()); s.step(flat());
  s.mic.mute();
  for (let i = 0; i < 8; i++) s.step(silence());
  s.mic.unmute();
  for (let i = 0; i < 8; i++) s.step(silence());
  assert.equal(s.ev.onset.length, 0);
});

test('new attack while one is pending flushes the pending onset first', async () => {
  const s = setup(); await s.mic.start();
  s.step(silence()); s.step(flat());           // атака t=60
  s.step(silence()); s.step(silence()); s.step(silence()); // 90, 120, 150
  assert.equal(s.ev.onset.length, 0);
  s.step(flat());                              // t=180: 120 мс после атаки, таймаут (150) ещё не вышел
  // onset мог появиться только из-за новой атаки
  assert.equal(s.ev.onset.length, 1);
  assert.equal(s.ev.onset[0].tMs, 60);
  assert.equal(s.ev.onset[0].freq, null);
});

test('ticks are skipped while ctx is not running', async () => {
  const s = setup(); await s.mic.start();
  s.ctx.state = 'suspended';
  s.step(flat());
  assert.equal(s.ev.level.length, 0);
});
