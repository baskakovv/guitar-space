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

// ---------- Task 7b: путь через AEC-ворклет ----------
import { AEC_BLOCK } from '../app/js/core/aec.js';
function setupAec({ headphones = false, worklet = true, playlog = null, sr = SR } = {}) {
  const frames = { raw: silence(), res: silence(), echo: new Float32Array(2048) };
  let t = 0, tickFn = null, ctxTime = 0;
  const node = (kind) => ({ kind, edges: [], connect(dest, out = 0, inp = 0) { this.edges.push({ dest, out, inp }); if (dest?.isAnalyser) dest.from = { node: this, out }; return dest; } });
  const pick = (from) => (from?.node.kind === 'src' ? frames.raw : from?.out === 0 ? frames.res : frames.echo);
  const ctx = {
    state: 'running', sampleRate: sr, get currentTime() { return ctxTime; },
    resume: async () => {},
    audioWorklet: worklet ? { addModule: async (u) => { ctx.loaded = u; } } : undefined,
    createMediaStreamSource: () => node('src'),
    createAnalyser: () => { const a = { isAnalyser: true, fftSize: 2048, from: null, getFloatTimeDomainData: (b) => { const f = pick(a.from); b.set(f.subarray(f.length - b.length)); } }; return a; },
  };
  let wn = null;
  class FakeWorklet {
    constructor(c, name, options) { this.kind = 'aec'; this.name = name; this.options = options; this.edges = []; this.port = { sent: [], onmessage: null, postMessage: (m) => this.port.sent.push(m) }; wn = this; }
    connect(dest, out = 0, inp = 0) { return node('x').connect.call(this, dest, out, inp); }
  }
  const master = node('master');
  let hp = headphones;
  Object.defineProperty(globalThis, 'navigator', { value: { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [] }) } }, configurable: true, writable: true });
  const mic = createMic(ctx, {
    reference: master, playlog, headphones: () => hp,
    AudioWorkletNode: worklet ? FakeWorklet : undefined, workletUrl: 'w.js',
    now: () => t, setInterval: (f) => { tickFn = f; return 1; },
  });
  const ev = { note: [], onset: [], level: [] };
  for (const k of Object.keys(ev)) mic.on(k, (e) => ev[k].push(e));
  // кадр: остаток res, оценка эха echo (громкость в дБ относительно остатка), сырой микрофон raw
  const step = ({ res = silence(), echoDb = null, raw = res } = {}, dt = 30) => {
    t += dt; ctxTime += dt / 1000;
    frames.res = res; frames.raw = raw;
    const r = Math.sqrt(res.reduce((s, x) => s + x * x, 0) / res.length);
    frames.echo = new Float32Array(2048).fill(echoDb == null ? 0 : r * Math.pow(10, echoDb / 20));
    tickFn();
  };
  return { mic, ctx, ev, step, master, get node() { return wn; }, setHeadphones: (v) => { hp = v; } };
}
const quiet = () => new Float32Array(N).fill(0.0004);

test('aec: граф — микрофон во вход 0, мастер во вход 1, анализаторы на выходах 0 и 1', async () => {
  const s = setupAec();
  assert.equal(await s.mic.start(), 'ok');
  const w = s.node;
  assert.ok(w, 'ворклет создан');
  assert.equal(w.name, 'aec');
  assert.equal(w.options.numberOfInputs, 2);
  assert.equal(w.options.numberOfOutputs, 2);
  assert.ok(s.master.edges.some((e) => e.dest === w && e.inp === 1), 'мастер → вход 1');
  assert.ok(w.edges.some((e) => e.out === 0 && e.dest.isAnalyser) && w.edges.some((e) => e.out === 1 && e.dest.isAnalyser));
  assert.equal(s.ctx.loaded, 'w.js');
  assert.equal(s.mic.aec.active, true);
});

test('aec: атака проходит, только если остаток выше оценки эха на 9 дБ', async () => {
  const s = setupAec(); await s.mic.start();
  s.step({ res: quiet() }); s.step({ res: quiet() });
  s.step({ res: sine(110), echoDb: -6 }); s.step({ res: sine(110), echoDb: -6 }); s.step({ res: sine(110), echoDb: -6 });
  for (let i = 0; i < 8; i++) s.step({ res: quiet() });
  assert.equal(s.ev.onset.length, 0, 'эхо −6 дБ: отброшено');
  assert.equal(s.ev.note.length, 0);
  s.step({ res: sine(110), echoDb: -12 }); s.step({ res: sine(110), echoDb: -12 }); s.step({ res: sine(110), echoDb: -12 });
  assert.equal(s.ev.onset.length, 1, 'остаток выше эха на 12 дБ: принято');
  assert.ok(Math.abs(s.ev.onset[0].freq - 110) < 1);
  assert.ok(s.ev.note.length >= 1);
});

test('aec: нота из playlog (±40 центов) принимается только при запасе ≥ 12 дБ', async () => {
  const notes = [];
  const playlog = { matches: (f, t, d) => notes.some((n) => Math.abs(1200 * Math.log2(f / n)) <= 40), activeAt: () => notes.map((freq) => ({ freq })) };
  const s = setupAec({ playlog }); await s.mic.start();
  notes.push(110 * Math.pow(2, 30 / 1200));
  s.step({ res: quiet() }); s.step({ res: quiet() });
  for (let i = 0; i < 3; i++) s.step({ res: sine(110), echoDb: -10 }); // 10 дБ: выше гейта 9, но ниже 12
  for (let i = 0; i < 8; i++) s.step({ res: quiet() });
  assert.equal(s.ev.onset.length, 0, 'совпала с нотой приложения → эхо');
  for (let i = 0; i < 3; i++) s.step({ res: sine(110), echoDb: -14 });
  assert.equal(s.ev.onset.length, 1, '14 дБ → это ребёнок в унисон');
  notes.length = 0;
  for (let i = 0; i < 8; i++) s.step({ res: quiet() });
  for (let i = 0; i < 3; i++) s.step({ res: sine(110), echoDb: -10 });
  assert.equal(s.ev.onset.length, 2, 'без ноты в playlog хватает 9 дБ');
});

test('aec: время онсета учитывает задержку ворклета (2 блока)', async () => {
  const s = setupAec(); await s.mic.start();
  s.step({ res: quiet() }); s.step({ res: quiet() });
  s.step({ res: sine(110) }); s.step({ res: sine(110) }); s.step({ res: sine(110) });
  assert.equal(s.ev.onset.length, 1);
  assert.ok(Math.abs(s.ev.onset[0].tMs - (90 - ((2 * AEC_BLOCK) / SR) * 1000)) < 1e-6, String(s.ev.onset[0].tMs));
});

test('aec: «наушники» — сырой микрофон без гейта и задержки; ворклету уходит enable:false', async () => {
  const s = setupAec({ headphones: true }); await s.mic.start();
  s.step({ res: quiet(), raw: quiet() }); s.step({ res: quiet(), raw: quiet() });
  for (let i = 0; i < 3; i++) s.step({ res: quiet(), raw: sine(110), echoDb: 0 });
  assert.equal(s.ev.onset.length, 1);
  assert.equal(s.ev.onset[0].tMs, 90);
  assert.ok(s.node.port.sent.some((m) => m.type === 'enable' && m.on === false));
  assert.equal(s.mic.aec.active, false);
  s.setHeadphones(false);
  s.step({ res: quiet() });
  assert.ok(s.node.port.sent.some((m) => m.type === 'enable' && m.on === true));
  assert.equal(s.mic.aec.active, true);
});

test('aec: без AudioWorklet — прежний сырой путь', async () => {
  const s = setupAec({ worklet: false }); await s.mic.start();
  assert.equal(s.node, null);
  s.step({ res: quiet(), raw: quiet() }); s.step({ res: quiet(), raw: quiet() });
  for (let i = 0; i < 3; i++) s.step({ res: quiet(), raw: sine(110), echoDb: 0 });
  assert.equal(s.ev.onset.length, 1);
  assert.equal(s.mic.aec.active, false);
});

test('aec: состояние ворклета (задержка, ERLE) доступно в mic.aec', async () => {
  const s = setupAec(); await s.mic.start();
  s.node.port.onmessage({ data: { type: 'state', state: { delayMs: 142.5, erleDb: 24.1, doubleTalk: false, converged: true } } });
  assert.equal(s.mic.aec.delayMs, 142.5);
  assert.equal(s.mic.aec.erleDb, 24.1);
  assert.equal(s.mic.aec.converged, true);
});

// ---------- поток для записи в альбом (Task 12): тот же сырой поток getUserMedia ----------
import { createFakeMic } from '../app/js/audio/fake-mic.js';

test('mic.stream: null до старта, после — сырой поток getUserMedia (не выход AEC); у фальшивого — null', async () => {
  const s = setup();
  assert.equal(s.mic.stream, null);
  await s.mic.start();
  assert.ok(s.mic.stream && typeof s.mic.stream.getTracks === 'function');
  const a = setupAec();
  await a.mic.start();
  assert.ok(a.mic.stream && typeof a.mic.stream.getTracks === 'function', 'с AEC поток тот же, сырой');
  const fake = createFakeMic();
  assert.equal(fake.stream, null);
  await fake.start();
  assert.equal(fake.stream, null);
});
