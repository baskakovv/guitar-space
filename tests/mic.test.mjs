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
function setupAec({ headphones = false, worklet = true, playlog = null, sr = SR, deps = {} } = {}) {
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
    now: () => t, setInterval: (f) => { tickFn = f; return 1; }, latencyWaitMs: 0, latencyRecheck: false, ...deps,
  });
  const ev = { note: [], onset: [], level: [] };
  const offs = Object.keys(ev).map((k) => mic.on(k, (e) => ev[k].push(e)));
  // кадр: остаток res, оценка эха echo (громкость в дБ относительно остатка), сырой микрофон raw
  const step = ({ res = silence(), echoDb = null, raw = res } = {}, dt = 30) => {
    t += dt; ctxTime += dt / 1000;
    frames.res = res; frames.raw = raw;
    const r = Math.sqrt(res.reduce((s, x) => s + x * x, 0) / res.length);
    frames.echo = new Float32Array(2048).fill(echoDb == null ? 0 : r * Math.pow(10, echoDb / 20));
    tickFn();
  };
  return { mic, ctx, ev, step, master, get node() { return wn; }, setHeadphones: (v) => { hp = v; }, offAll: () => offs.forEach((f) => f()) };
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

test('aec: атака проходит, только если остаток выше оценки эха на 12 дБ', async () => {
  const s = setupAec(); await s.mic.start();
  s.step({ res: quiet() }); s.step({ res: quiet() });
  s.step({ res: sine(110), echoDb: -9 }); s.step({ res: sine(110), echoDb: -9 }); s.step({ res: sine(110), echoDb: -9 });
  for (let i = 0; i < 9; i++) s.step({ res: quiet() });
  assert.equal(s.ev.onset.length, 0, 'эхо −9 дБ: отброшено');
  assert.equal(s.ev.note.length, 0);
  s.step({ res: sine(110), echoDb: -14 }); s.step({ res: sine(110), echoDb: -14 }); s.step({ res: sine(110), echoDb: -14 });
  assert.equal(s.ev.onset.length, 1, 'остаток выше эха на 14 дБ: принято');
  assert.ok(Math.abs(s.ev.onset[0].freq - 110) < 1);
  assert.ok(s.ev.note.length >= 1);
});

test('aec: нота из playlog (±40 центов) принимается только при запасе ≥ 15 дБ у атаки', async () => {
  const notes = [];
  const playlog = { matches: (f, t, d) => notes.some((n) => Math.abs(1200 * Math.log2(f / n)) <= 40), activeAt: () => notes.map((freq) => ({ freq })) };
  const s = setupAec({ playlog }); await s.mic.start();
  notes.push(110 * Math.pow(2, 30 / 1200));
  s.step({ res: quiet() }); s.step({ res: quiet() });
  for (let i = 0; i < 3; i++) s.step({ res: sine(110), echoDb: -13 }); // 13 дБ: выше гейта 12, но ниже 15
  for (let i = 0; i < 9; i++) s.step({ res: quiet() });
  assert.equal(s.ev.onset.length, 0, 'совпала с нотой приложения → эхо');
  for (let i = 0; i < 3; i++) s.step({ res: sine(110), echoDb: -17 });
  assert.equal(s.ev.onset.length, 1, '17 дБ → это ребёнок в унисон');
  notes.length = 0;
  for (let i = 0; i < 9; i++) s.step({ res: quiet() });
  for (let i = 0; i < 3; i++) s.step({ res: sine(110), echoDb: -13 });
  assert.equal(s.ev.onset.length, 2, 'без ноты в playlog хватает 12 дБ');
});

test('aec: playlog — решение по запасу у атаки: эхо приложения догнало ребёнка, нота всё равно принята', async () => {
  const notes = [110];
  const playlog = { matches: (f) => notes.some((n) => Math.abs(1200 * Math.log2(f / n)) <= 40) };
  const s = setupAec({ playlog }); await s.mic.start();
  s.step({ res: quiet() }); s.step({ res: quiet() });
  s.step({ res: sine(110), echoDb: -30 }); // атака чистая (запас 30 дБ)
  s.step({ res: sine(110), echoDb: -4 }); s.step({ res: sine(110), echoDb: -4 }); // эхо той же ноты пришло
  assert.equal(s.ev.onset.length, 1);
  assert.ok(Math.abs(s.ev.onset[0].freq - 110) < 1);
});

test('aec: время онсета учитывает задержку ворклета (2 блока + 1 блок постфильтра)', async () => {
  const s = setupAec(); await s.mic.start();
  s.step({ res: quiet() }); s.step({ res: quiet() });
  s.step({ res: sine(110) }); s.step({ res: sine(110) }); s.step({ res: sine(110) });
  assert.equal(s.ev.onset.length, 1);
  assert.ok(Math.abs(s.ev.onset[0].tMs - (90 - ((3 * AEC_BLOCK) / SR) * 1000)) < 1e-6, String(s.ev.onset[0].tMs));
  const s2 = setupAec({ deps: { aecPost: false } }); await s2.mic.start();
  assert.equal(s2.node.options.processorOptions.post, false);
  s2.step({ res: quiet() }); s2.step({ res: quiet() });
  s2.step({ res: sine(110) }); s2.step({ res: sine(110) }); s2.step({ res: sine(110) });
  assert.ok(Math.abs(s2.ev.onset[0].tMs - (90 - ((2 * AEC_BLOCK) / SR) * 1000)) < 1e-6);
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

test('aec: состояние ворклета (задержка, ERLE) доступно в mic.aec и mic.aecState()', async () => {
  const s = setupAec(); await s.mic.start();
  s.node.port.onmessage({ data: { type: 'state', state: { delayMs: 142.5, erleDb: 24.1, doubleTalk: false, converged: true, restored: 'kept' } } });
  assert.equal(s.mic.aec.delayMs, 142.5);
  assert.equal(s.mic.aec.erleDb, 24.1);
  assert.equal(s.mic.aec.converged, true);
  const st = s.mic.aecState();
  assert.equal(st.converged, true); assert.equal(st.erleDb, 24.1); assert.equal(st.delayMs, 142.5);
  assert.equal(st.active, true); assert.equal(st.restored, 'kept');
  s.setHeadphones(true); s.step({ res: quiet() });
  assert.equal(s.mic.aecState().converged, false, 'в наушниках AEC не работает');
});

test('aec: processorOptions — блок, хвост, постфильтр, запас задержки и стартовая задержка прошлой проверки', async () => {
  const s = setupAec({ deps: { aecSeed: () => ({ delayMs: 123 }), blockSize: 512 } }); await s.mic.start();
  const o = s.node.options.processorOptions;
  assert.equal(o.blockSize, 512); assert.equal(o.tailMs, 150); assert.equal(o.post, true);
  assert.equal(o.delayMs, 123);
  assert.ok(o.maxDelayMs >= 400 && o.maxDelayMs <= 800);
  const s2 = setupAec({ deps: { aecSeed: () => ({ delayMs: 5000 }) } }); await s2.mic.start();
  assert.equal(s2.node.options.processorOptions.delayMs, null, 'задержка за пределами — не используем');
});

test('aec: listening(true/false) — сообщения learn ворклету, без повторов', async () => {
  const s = setupAec(); await s.mic.start();
  const learn = () => s.node.port.sent.filter((m) => m.type === 'learn').map((m) => m.on);
  assert.deepEqual(learn(), [true], 'при старте фильтр учится');
  s.mic.listening(true); s.mic.listening(true);
  assert.deepEqual(learn(), [true, false]);
  assert.equal(s.mic.isListening, true); assert.equal(s.mic.aecState().learning, false);
  s.mic.listening(false);
  assert.deepEqual(learn(), [true, false, true]);
  // слушает до старта микрофона: ворклет сразу узнаёт, что учиться нельзя
  const s2 = setupAec(); s2.mic.listening(true); await s2.mic.start();
  assert.deepEqual(s2.node.port.sent.filter((m) => m.type === 'learn').map((m) => m.on), [false]);
});

test('aec: забытый listening(true) без подписчиков онсетов/нот через 5 с снимается сам', async () => {
  const s = setupAec(); await s.mic.start();
  s.mic.listening(true);
  for (let i = 0; i < 200; i++) s.step({ res: quiet() }); // 6 с: подписчики есть — держим
  assert.equal(s.mic.isListening, true);
  s.offAll(); s.offAll(); // повторная отписка ничего не ломает
  const lvl = []; s.mic.on('level', (e) => lvl.push(e)); // уровень — не «слушает ребёнка»
  for (let i = 0; i < 160; i++) s.step({ res: quiet() }); // 4,8 с — ещё держим
  assert.equal(s.mic.isListening, true);
  for (let i = 0; i < 10; i++) s.step({ res: quiet() });
  assert.equal(s.mic.isListening, false);
  assert.equal(s.node.port.sent.filter((m) => m.type === 'learn').at(-1).on, true);
});

test('aec: отвергнутая атака эха не занимает паузу после атаки; ребёнок через 60 мс принят', async () => {
  const s = setupAec(); await s.mic.start();
  s.step({ res: quiet() }); s.step({ res: quiet() });
  s.step({ res: sine(220, 0.05), echoDb: 0 }); // атака эха (гейт закрыт) — t=90
  s.step({ res: sine(220, 0.05), echoDb: 0 });
  s.step({ res: sine(110, 0.5), echoDb: -30 }); // t=150: ребёнок, 60 мс спустя
  s.step({ res: sine(110, 0.5), echoDb: -30 }); s.step({ res: sine(110, 0.5), echoDb: -30 });
  assert.equal(s.ev.onset.length, 1);
  assert.ok(Math.abs(s.ev.onset[0].freq - 110) < 1);
});

test('aec: повторная «атака» той же высоты сразу после принятой ноты — та же нота (одна)', async () => {
  const s = setupAec(); await s.mic.start();
  s.step({ res: quiet() }); s.step({ res: quiet() });
  for (let i = 0; i < 3; i++) s.step({ res: sine(110, 0.1), echoDb: -30 }); // нота принята
  for (let i = 0; i < 2; i++) s.step({ res: sine(110, 0.04), echoDb: -30 });
  for (let i = 0; i < 3; i++) s.step({ res: sine(110.5, 0.3), echoDb: -30 }); // уровень снова вырос (через 150 мс)
  for (let i = 0; i < 8; i++) s.step({ res: quiet() });
  assert.equal(s.ev.onset.length, 1, JSON.stringify(s.ev.onset));
  // а другая высота сразу после — новая нота
  for (let i = 0; i < 3; i++) s.step({ res: sine(165, 0.3), echoDb: -30 });
  assert.equal(s.ev.onset.length, 2);
});

test('aec: эха нет (наушники; приложение молчит) — та же струна дважды быстрее 250 мс: обе ноты', async () => {
  const twice = (s, echoDb) => {
    s.step({ res: quiet(), raw: quiet() }); s.step({ res: quiet(), raw: quiet() });
    for (let i = 0; i < 3; i++) s.step({ res: sine(110, 0.1), raw: sine(110, 0.1), echoDb }); // первая нота
    for (let i = 0; i < 2; i++) s.step({ res: sine(110, 0.04), raw: sine(110, 0.04), echoDb });
    for (let i = 0; i < 3; i++) s.step({ res: sine(110.5, 0.3), raw: sine(110.5, 0.3), echoDb }); // снова через 150 мс
    for (let i = 0; i < 8; i++) s.step({ res: quiet(), raw: quiet() });
  };
  const hp = setupAec({ headphones: true }); await hp.mic.start();
  twice(hp, null);
  assert.equal(hp.ev.onset.length, 2, `наушники: ${JSON.stringify(hp.ev.onset)}`);
  const silent = setupAec(); await silent.mic.start();
  twice(silent, null); // AEC включён, но оценка эха нулевая: приложение молчит
  assert.equal(silent.ev.onset.length, 2, `без эха: ${JSON.stringify(silent.ev.onset)}`);
});

test('aec: атака без высоты — только с запасом ≥ 15 дБ', async () => {
  const s = setupAec(); await s.mic.start();
  s.step({ res: quiet() }); s.step({ res: quiet() });
  s.step({ res: flat(), echoDb: -13 });
  for (let i = 0; i < 9; i++) s.step({ res: quiet() });
  assert.equal(s.ev.onset.length, 0, '13 дБ без высоты — не принято');
  s.step({ res: flat(), echoDb: -20 });
  for (let i = 0; i < 9; i++) s.step({ res: quiet() });
  assert.equal(s.ev.onset.length, 1);
  assert.equal(s.ev.onset[0].freq, null);
});

test('aec: фильтр восстанавливается из хранилища при старте и сохраняется в конце окна настройки, если хорошо работает', async () => {
  const saved = [];
  const store = { load: async (k) => (k === 'sr:44100' ? { v: 1, W: new Float32Array(4) } : null), save: async (k, st) => { saved.push([k, st]); return true; } };
  let t = 0;
  const s = setupAec({ deps: { aecStore: store, now: () => t } }); await s.mic.start();
  assert.ok(s.node.port.sent.some((m) => m.type === 'import' && m.state.v === 1), 'снимок отправлен ворклету');
  const good = { delayMs: 100, erleDb: 22, converged: true };
  const exports = () => s.node.port.sent.filter((m) => m.type === 'export').length;
  s.mic.tuning(true);
  s.node.port.onmessage({ data: { type: 'state', state: good } });
  s.mic.tuning(false);
  s.mic.listening(true);
  s.node.port.onmessage({ data: { type: 'state', state: good } });
  assert.equal(exports(), 0, 'шаг слушает — не сохраняем');
  s.mic.listening(false);
  s.node.port.onmessage({ data: { type: 'state', state: { ...good, erleDb: 12 } } });
  assert.equal(exports(), 0, 'ERLE мала — не сохраняем');
  s.node.port.onmessage({ data: { type: 'state', state: good } });
  assert.equal(exports(), 1, 'окно настройки кончилось, фильтр хорош — сохраняем один раз');
  s.node.port.onmessage({ data: { type: 'snapshot', state: { v: 1, W: new Float32Array(2) } } });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(saved.length, 1); assert.equal(saved[0][0], 'sr:44100');
  t += 120000;
  s.node.port.onmessage({ data: { type: 'state', state: good } });
  assert.equal(exports(), 1, 'замороженный фильтр не меняется — и не пересохраняется');
  s.mic.tuning(true); t += 500; s.mic.tuning(false);
  s.node.port.onmessage({ data: { type: 'state', state: good } });
  assert.equal(exports(), 2, 'следующее окно настройки — снова сохраняем');
  const p = s.mic.saveAec();
  s.node.port.onmessage({ data: { type: 'snapshot', state: null } });
  assert.equal(await p, false, 'нечего сохранять');
});

test('aec: фильтр учится только в окне настройки или пока не сошёлся; пока шаг слушает — никогда', async () => {
  const s = setupAec(); await s.mic.start();
  const learn = () => s.node.port.sent.filter((m) => m.type === 'learn').map((m) => m.on);
  const state = (converged) => s.node.port.onmessage({ data: { type: 'state', state: { delayMs: 100, erleDb: converged ? 22 : 3, converged } } });
  assert.deepEqual(learn(), [true], 'не сошёлся — учится');
  state(true);
  assert.deepEqual(learn(), [true, false], 'сошёлся — замер (ребёнок может играть, пока Аккордий говорит)');
  assert.equal(s.mic.aecState().learning, false);
  s.mic.tuning(true);
  assert.deepEqual(learn(), [true, false, true], 'окно настройки — учится и сошедшийся');
  assert.equal(s.mic.aecState().tuning, true);
  s.mic.listening(true);
  assert.deepEqual(learn(), [true, false, true, false], 'шаг слушает — не учится, даже в окне настройки');
  s.mic.listening(false); s.mic.tuning(false);
  assert.deepEqual(learn(), [true, false, true, false, true, false]);
  state(false); // сторож сбросил фильтр, шаг не слушает — учится снова
  assert.equal(learn().at(-1), true);
  s.mic.listening(true);
  assert.equal(learn().at(-1), false);
  state(false); state(true); state(false);
  assert.equal(learn().at(-1), false, 'пока слушает — состояние фильтра не включает обучение');
});

test('aec: шаг слушает, а фильтр не сошёлся 1,5 с — сырой микрофон без гейта; сошёлся — снова AEC', async () => {
  const s = setupAec(); await s.mic.start();
  const loudRaw = () => sine(110, 0.3);
  s.mic.listening(true);
  // 1,2 с: остаток «утонул» в оценке эха (осторожный гейт) — ребёнка не слышно
  for (let i = 0; i < 38; i++) s.step({ res: quiet(), raw: quiet(), echoDb: 0 });
  s.step({ res: sine(110, 0.3), raw: loudRaw(), echoDb: 0 }); s.step({ res: sine(110, 0.3), raw: loudRaw(), echoDb: 0 }); s.step({ res: sine(110, 0.3), raw: loudRaw(), echoDb: 0 });
  for (let i = 0; i < 5; i++) s.step({ res: quiet(), raw: quiet(), echoDb: 0 });
  assert.equal(s.ev.onset.length, 0, 'до 1,5 с — осторожный гейт');
  assert.equal(s.mic.aecState().fallback, false);
  for (let i = 0; i < 10; i++) s.step({ res: quiet(), raw: quiet(), echoDb: 0 });
  assert.equal(s.mic.aecState().fallback, true, 'после 1,5 с — запасной путь');
  s.step({ res: quiet(), raw: loudRaw(), echoDb: 0 }); s.step({ res: quiet(), raw: loudRaw(), echoDb: 0 }); s.step({ res: quiet(), raw: loudRaw(), echoDb: 0 });
  assert.equal(s.ev.onset.length, 1, 'ребёнок слышен по сырому микрофону');
  assert.ok(Math.abs(s.ev.onset[0].freq - 110) < 1);
  for (let i = 0; i < 10; i++) s.step({ res: quiet(), raw: quiet(), echoDb: 0 });
  s.node.port.onmessage({ data: { type: 'state', state: { delayMs: 100, erleDb: 22, converged: true } } });
  s.step({ res: quiet(), raw: loudRaw(), echoDb: 0 }); // смена источника: скачок уровня — не атака
  assert.equal(s.mic.aecState().fallback, false, 'сошёлся — снова AEC');
  for (let i = 0; i < 3; i++) s.step({ res: quiet(), raw: loudRaw(), echoDb: 0 });
  assert.equal(s.ev.onset.length, 1, 'сырой микрофон больше не слушаем');
  // шаг кончился — запасной путь выключен сразу
  s.node.port.onmessage({ data: { type: 'state', state: { delayMs: 100, erleDb: 3, converged: false } } });
  for (let i = 0; i < 60; i++) s.step({ res: quiet(), raw: quiet(), echoDb: 0 });
  assert.equal(s.mic.aecState().fallback, true);
  s.mic.listening(false);
  assert.equal(s.mic.aecState().fallback, false);
});

test('aec: задержка вывода выросла после старта — ворклету уходит reconfigure', async () => {
  const s = setupAec({ deps: { latencyRecheck: true, latencyRecheckMs: 5 } });
  s.ctx.outputLatency = 0.1;
  await s.mic.start();
  const first = s.node.options.processorOptions.maxDelayMs;
  s.ctx.outputLatency = 0.6;
  await new Promise((r) => setTimeout(r, 20));
  const m = s.node.port.sent.find((x) => x.type === 'reconfigure');
  assert.ok(m && m.maxDelayMs > first, JSON.stringify(m));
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

// ---------- вход: микрофон планшета или звуковая карта (выбор папы, settings.inputId) ----------
function setupInput({ inputId = null, failExact = null } = {}) {
  const calls = [];
  const md = { getUserMedia: async (c) => { calls.push(c); if (failExact && c.audio.deviceId) throw err(failExact); return { getTracks: () => [] }; } };
  Object.defineProperty(globalThis, 'navigator', { value: { mediaDevices: md }, configurable: true, writable: true });
  const ctx = { state: 'running', sampleRate: SR, resume: async () => {}, createMediaStreamSource: () => ({ connect() {} }), createAnalyser: () => ({ fftSize: 0, getFloatTimeDomainData() {} }) };
  const mic = createMic(ctx, { now: () => 0, setInterval: () => 1, inputId: () => inputId });
  return { mic, calls };
}
test('вход: без выбора — микрофон по умолчанию, mic.input = builtin', async () => {
  const s = setupInput();
  assert.equal(await s.mic.start(), 'ok');
  assert.equal(s.calls[0].audio.deviceId, undefined);
  assert.equal(s.mic.input, 'builtin');
});
test('вход: выбрана карта — deviceId exact, остальные ограничения те же, mic.input = cable', async () => {
  const s = setupInput({ inputId: 'card-1' });
  assert.equal(await s.mic.start(), 'ok');
  assert.deepEqual(s.calls[0].audio.deviceId, { exact: 'card-1' });
  assert.equal(s.calls[0].audio.channelCount, 1);
  assert.equal(s.calls[0].audio.echoCancellation, false);
  assert.equal(s.mic.input, 'cable');
});
test('вход: карта не найдена — повтор без deviceId, mic.input = fallback', async () => {
  for (const name of ['OverconstrainedError', 'NotFoundError']) {
    const s = setupInput({ inputId: 'card-1', failExact: name });
    assert.equal(await s.mic.start(), 'ok');
    assert.equal(s.calls.length, 2);
    assert.equal(s.calls[1].audio.deviceId, undefined);
    assert.equal(s.mic.input, 'fallback');
  }
});
test('вход: по кабелю подавитель эха выключен, как в наушниках', async () => {
  const s = setupAec({ deps: { inputId: () => 'card-1' } }); await s.mic.start();
  s.step({ res: quiet(), raw: quiet() });
  assert.equal(s.mic.input, 'cable');
  assert.ok(s.node.port.sent.some((m) => m.type === 'enable' && m.on === false));
  assert.equal(s.mic.aec.active, false);
});

test('frame: копия последнего кадра; до старта и пока микрофон глух — null', async () => {
  const s = setup(); assert.equal(s.mic.frame(), null); await s.mic.start(); s.step(sine(330));
  const f = s.mic.frame(); assert.equal(f.rate, SR); assert.equal(f.buf.length, N); assert.ok(Math.max(...f.buf) > 0.4); f.buf.fill(0); assert.ok(Math.max(...s.mic.frame().buf) > 0.4);
  s.mic.mute(); assert.equal(s.mic.frame(), null);
});
