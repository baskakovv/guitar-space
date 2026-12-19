import test from 'node:test';
import assert from 'node:assert/strict';
import { createMic } from '../app/js/audio/mic.js';

const SR = 44100, N = 4096;
// Сигнал — функция абсолютного отсчёта: микрофон слышит непрерывный звук, а не застывшие кадры
const silence = () => () => 0;
/** Щипок струны в тот отсчёт, когда сигнал впервые спросили: основной тон и обертоны, нарастает за 3 мс, медленно гаснет. */
function string(f, a = 0.5) {
  let from = null;
  return (i) => {
    from ??= i; const t = (i - from) / SR; let v = 0;
    for (let h = 1; h <= 6; h++) v += (Math.sin(2 * Math.PI * f * h * t + h) / h) * Math.exp(-t * (0.5 + 0.4 * h));
    return 0.5 * a * v * Math.min(1, t / 0.003);
  };
}
/** Услышанные ноты → midi (хлопок — null). */
const midis = (onsets) => onsets.map((o) => o.freq && Math.round(69 + 12 * Math.log2(o.freq / 440)));
const mix = (...xs) => (i) => xs.reduce((v, x) => v + x(i), 0);
const hiss = (i) => { const x = Math.sin(i * 12.9898) * 43758.5453; return 2 * (x - Math.floor(x)) - 1; };
const quiet = () => (i) => 0.0004 * hiss(i); // тихая комната
/** Хлопок: шумный удар без высоты, спадает за ~40 мс от отсчёта from. */
const clap = (from, a = 0.6) => (i) => quiet()(i) + (i >= from ? a * Math.exp(-(i - from) / (0.012 * SR)) * hiss(i + 7) : 0);
/** Последние 32768 отсчётов непрерывного сигнала, как у анализатора. */
function tape() {
  const buf = new Float32Array(32768);
  return { buf, add(sig, from, n) { buf.copyWithin(0, n); for (let i = 0; i < n; i++) buf[buf.length - n + i] = sig(from + i); }, read: (b) => b.set(buf.subarray(buf.length - b.length)) };
}
const near = (got, want, tol) => assert.ok(Math.abs(got - want) <= tol, `${got} вместо ${want} ±${tol}`);

function setup({ gum, state = 'running', analyserThrows = false } = {}) {
  const line = tape();
  let t = 0, pos = 0;
  let tickFn = null;
  const tracks = [{ stopped: false, stop() { this.stopped = true; } }];
  const stream = { getTracks: () => tracks };
  const analyser = { fftSize: 0, getFloatTimeDomainData: line.read };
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
  // один тик: прошло dt мс, всё это время звучал sig
  const step = (sig, dt = 30) => { t += dt; const to = Math.round((t * SR) / 1000); line.add(sig, pos, to - pos); pos = to; tickFn(); };
  const run = (sig, ms) => { for (let x = 0; x < ms; x += 30) step(sig); };
  return { mic, ctx, ev, step, run, at: () => pos, tracks, md, get calls() { return calls; }, setT: (v) => { t = v; } };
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

test('щипок: ровно один онсет, во время удара, с высотой; пока струна тянется — события note', async () => {
  const s = setup(); await s.mic.start();
  s.run(quiet(), 300); s.run(string(110), 400);
  assert.equal(s.ev.onset.length, 1);
  near(s.ev.onset[0].tMs, 300, 20); near(s.ev.onset[0].freq, 110, 1);
  assert.ok(s.ev.note.length >= 2); assert.ok(s.ev.level.length >= 20);
});

test('новая струна поверх громко звенящей прошлой: громкость почти не выросла, а щипок слышен', async () => {
  const s = setup(); await s.mic.start();
  const low = string(146.83, 0.5), high = string(329.63, 0.2);
  s.run(quiet(), 300); s.run(low, 500); s.run(mix(low, high), 400);
  assert.deepEqual(midis(s.ev.onset), [50, 64]);
  near(s.ev.onset[1].tMs, 810, 25);
});

test('тихий микрофон планшета: струна в 25 раз тише прежнего порога громкости всё равно слышна', async () => {
  const s = setup(); await s.mic.start();
  const room = (i) => 0.00004 * hiss(i), soft = string(196, 0.002);
  s.run(room, 300); s.run(mix(room, soft), 400);
  assert.equal(s.ev.onset.length, 1); near(s.ev.onset[0].freq, 196, 1.5);
});

test('хлопок — онсет без высоты, во время удара', async () => {
  const s = setup(); await s.mic.start();
  s.run(quiet(), 300); s.run(clap(s.at()), 400);
  assert.equal(s.ev.onset.length, 1); assert.equal(s.ev.onset[0].freq, null); near(s.ev.onset[0].tMs, 300, 25);
});

test('тихий микрофон планшета: хлопок тоже слышен, а шорох тихой комнаты — нет', async () => {
  const s = setup(); await s.mic.start();
  const room = (i) => 0.00004 * hiss(i), from = Math.round(0.9 * SR);
  s.run(room, 900); assert.equal(s.ev.onset.length, 0);
  s.run((i) => room(i) + clap(from, 0.02)(i) - quiet()(i), 400);
  assert.equal(s.ev.onset.length, 1); assert.equal(s.ev.onset[0].freq, null);
});

test('удар по трём струнам, которые ждёт шаг: один онсет, и поверх ещё звенящего аккорда тоже', async () => {
  const s = setup(); await s.mic.start(); s.mic.expect(() => [55, 60, 64]);
  const chord = (a) => mix(...[55, 60, 64].map((m) => string(440 * 2 ** ((m - 69) / 12), a)));
  const one = chord(0.02), two = chord(0.02);
  s.run(quiet(), 300); s.run(one, 600); s.run(mix(one, two), 400);
  assert.equal(s.ev.onset.length, 2); near(s.ev.onset[1].tMs, 900, 30);
});

test('mute before attack -> no note/onset, level continues', async () => {
  const s = setup(); await s.mic.start();
  s.run(quiet(), 300); s.mic.mute(); s.run(string(110), 400);
  assert.equal(s.ev.onset.length + s.ev.note.length, 0);
  assert.ok(s.ev.level.length >= 20);
});

test('щипок был, пока микрофон заглушен, — не выдаётся и после unmute; следующий слышен', async () => {
  const s = setup(); await s.mic.start();
  s.run(quiet(), 300); const x = string(110); s.step(x); s.mic.mute(); s.step(x); s.mic.unmute(); s.run(x, 400);
  assert.equal(s.ev.onset.length, 0);
  s.run(mix(x, string(247)), 300);
  assert.deepEqual(midis(s.ev.onset), [59]);
});

test('два хлопка и две струны через 150 мс: оба события, каждое в своё время', async () => {
  const s = setup(); await s.mic.start();
  s.run(quiet(), 300); s.run(clap(s.at()), 150); s.run(clap(s.at()), 400);
  assert.deepEqual(s.ev.onset.map((o) => o.freq), [null, null]); near(s.ev.onset[0].tMs, 300, 25); near(s.ev.onset[1].tMs, 450, 25);
  const n = setup(); await n.mic.start(); n.run(quiet(), 300); n.run(string(196), 150); n.run(string(247), 400);
  assert.deepEqual(midis(n.ev.onset), [55, 59]);
});

test('экран был занят: тик опоздал на 400 мс — щипок не потерян и время верное', async () => {
  const s = setup(); await s.mic.start();
  s.run(quiet(), 300); const x = string(196); s.step(x, 400); s.run(x, 120);
  assert.equal(s.ev.onset.length, 1); near(s.ev.onset[0].tMs, 300, 25); near(s.ev.onset[0].freq, 196, 1.5);
});

test('expect: шаг ждёт ноту — из двух струн сразу выбрана она; снятая подсказка не действует; ошибка шага не роняет микрофон', async () => {
  const both = () => mix(string(246.94, 0.5), string(329.63, 0.3));
  const hear = async (fn) => { const s = setup(); await s.mic.start(); const off = fn && s.mic.expect(fn); s.run(quiet(), 300); s.run(both(), 400); off?.(); return midis(s.ev.onset); };
  assert.deepEqual(await hear(() => [64]), [64]); assert.deepEqual(await hear(() => [59]), [59]);
  assert.equal((await hear(() => { throw new Error('шаг закрыт'); })).length, 1);
  const s = setup(); await s.mic.start(); const a = s.mic.expect(() => [64]), b = s.mic.expect(() => [59]); a(); // старый шаг снимает только своё
  s.run(quiet(), 300); s.run(both(), 400); assert.deepEqual(midis(s.ev.onset), [59]); b();
});

test('ticks are skipped while ctx is not running', async () => {
  const s = setup(); await s.mic.start();
  s.ctx.state = 'suspended';
  s.step(string(110));
  assert.equal(s.ev.level.length, 0);
});

// ---------- Task 7b: путь через AEC-ворклет ----------
import { AEC_BLOCK } from '../app/js/core/aec.js';
function setupAec({ headphones = false, worklet = true, playlog = null, sr = SR, deps = {} } = {}) {
  const frames = { raw: tape(), res: tape(), echo: tape() };
  let t = 0, tickFn = null, pos = 0;
  const node = (kind) => ({ kind, edges: [], connect(dest, out = 0, inp = 0) { this.edges.push({ dest, out, inp }); if (dest?.isAnalyser) dest.from = { node: this, out }; return dest; } });
  const pick = (from) => (from?.node.kind === 'src' ? frames.raw : from?.out === 0 ? frames.res : frames.echo);
  const ctx = {
    state: 'running', sampleRate: sr, get currentTime() { return pos / sr; },
    resume: async () => {},
    audioWorklet: worklet ? { addModule: async (u) => { ctx.loaded = u; } } : undefined,
    createMediaStreamSource: () => node('src'),
    createAnalyser: () => { const a = { isAnalyser: true, fftSize: 2048, from: null, getFloatTimeDomainData: (b) => pick(a.from).read(b) }; return a; },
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
  // один тик: остаток res, оценка эха (echo — свой сигнал или echoDb — громкость относительно остатка), сырой микрофон raw
  const step = ({ res = silence(), echoDb = null, echo = null, raw = res } = {}, dt = 30) => {
    t += dt; const to = Math.round((t * sr) / 1000), n = to - pos, g = echoDb == null ? 0 : Math.pow(10, echoDb / 20);
    frames.res.add(res, pos, n); frames.raw.add(raw, pos, n); frames.echo.add(echo ?? ((i) => g * res(i)), pos, n);
    pos = to; tickFn();
  };
  const run = (x, ms) => { for (let k = 0; k < ms; k += 30) step(x); };
  return { mic, ctx, ev, step, run, at: () => pos, master, get node() { return wn; }, setHeadphones: (v) => { hp = v; }, offAll: () => offs.forEach((f) => f()) };
}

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

test('aec: звук, который целиком объясняет оценка эха, — не щипок; note — с запасом 12 дБ', async () => {
  const s = setupAec(); await s.mic.start();
  s.run({ res: quiet() }, 300); s.run({ res: string(110), echoDb: 0 }, 400); s.run({ res: quiet() }, 300);
  assert.equal(s.ev.onset.length, 0); assert.equal(s.ev.note.length, 0);
  s.run({ res: string(110), echoDb: -14 }, 400);
  assert.equal(s.ev.onset.length, 1); near(s.ev.onset[0].freq, 110, 1); assert.ok(s.ev.note.length >= 1);
});

test('aec: остаток оркестра не тише ребёнка, но на других частотах — струна слышна (прежний гейт требовал 12 дБ)', async () => {
  const s = setupAec(); await s.mic.start();
  const band = mix(string(440, 0.2), string(554.4, 0.2)), kid = string(196, 0.3);
  s.mic.expect(() => [55]);
  s.run({ res: quiet() }, 300); s.run({ res: band, echo: band }, 400); s.run({ res: mix(band, kid), echo: band }, 400);
  assert.deepEqual(midis(s.ev.onset), [55]);
});

test('aec: нота самой игры (playlog), пробившаяся через подавитель, не засчитана; её же ждёт шаг и она громкая — это ребёнок', async () => {
  const playlog = { matches: (f) => Math.abs(1200 * Math.log2(f / 110)) <= 40, activeAt: () => [{ freq: 110 }] };
  const hear = async (echoDb, want) => { const s = setupAec({ playlog }); await s.mic.start(); if (want) s.mic.expect(() => [want]); s.run({ res: quiet() }, 300); s.run({ res: string(111), echoDb }, 400); return s.ev; };
  assert.equal((await hear(-13, null)).onset.filter((o) => o.freq).length, 0, 'не ждём — это эхо');
  assert.equal((await hear(-5, 45)).onset.filter((o) => o.freq).length, 0, 'ждём, но вся громкость — от эха');
  const kid = await hear(-17, 45); assert.equal(kid.onset.filter((o) => o.freq).length, 1, 'в унисон с игрой'); assert.ok(kid.note.length >= 1);
  assert.equal((await hear(-13, 45)).note.length, 0, 'note: нота приложения — с запасом 15 дБ');
});

test('aec: время онсета учитывает задержку ворклета (2 блока + 1 блок постфильтра)', async () => {
  const at = async (deps) => { const s = setupAec({ deps }); await s.mic.start(); s.run({ res: quiet() }, 300); s.run({ res: string(110) }, 400); assert.equal(s.ev.onset.length, 1); return [s.ev.onset[0].tMs, s]; };
  const [raw] = await at({ headphones: () => true }), [post] = await at({}), [plain, s2] = await at({ aecPost: false });
  assert.equal(s2.node.options.processorOptions.post, false);
  near(raw - post, ((3 * AEC_BLOCK) / SR) * 1000, 1e-6); near(raw - plain, ((2 * AEC_BLOCK) / SR) * 1000, 1e-6); near(raw, 300, 20);
});

test('aec: «наушники» — сырой микрофон без гейта и задержки; ворклету уходит enable:false', async () => {
  const s = setupAec({ headphones: true }); await s.mic.start();
  s.run({ res: quiet(), raw: quiet() }, 300); s.run({ res: quiet(), raw: string(110), echo: string(110) }, 400);
  assert.equal(s.ev.onset.length, 1); near(s.ev.onset[0].tMs, 300, 20);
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
  s.run({ res: quiet() }, 300); s.run({ res: quiet(), raw: string(110) }, 400);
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

test('aec: эхо ноты игры не занимает паузу после щипка; ребёнок через 60 мс слышен', async () => {
  const s = setupAec(); await s.mic.start();
  const app = string(220, 0.05);
  s.run({ res: quiet() }, 300); s.run({ res: app, echo: app }, 60); s.run({ res: mix(app, string(147)), echo: app }, 400);
  assert.deepEqual(midis(s.ev.onset), [50]);
});

/** Та же струна дважды через 150 мс (вторая громче), затем другая. */
const twice = (s, echoOf) => {
  const go = (f, a, ms) => s.run({ res: string(f, a), raw: string(f, a), echo: echoOf?.(f, a) ?? silence() }, ms);
  s.run({ res: quiet(), raw: quiet() }, 300); go(110, 0.1, 150); go(110, 0.4, 400);
  return s.ev.onset.length;
};
test('aec: пока звучит игра, повторная «атака» той же высоты сразу после принятой — та же нота; другая высота — новая', async () => {
  const s = setupAec(); await s.mic.start();
  assert.equal(twice(s, (f, a) => string(f, a * 0.03)), 1, JSON.stringify(s.ev.onset));
  s.run({ res: string(165, 0.3), echoDb: -30 }, 300);
  assert.equal(s.ev.onset.length, 2);
});

test('aec: эха нет (наушники; приложение молчит) — та же струна дважды быстрее 250 мс: обе ноты', async () => {
  const hp = setupAec({ headphones: true }); await hp.mic.start();
  assert.equal(twice(hp), 2, `наушники: ${JSON.stringify(hp.ev.onset)}`);
  const silent = setupAec(); await silent.mic.start();
  assert.equal(twice(silent), 2, `без эха: ${JSON.stringify(silent.ev.onset)}`); // AEC включён, но оценка эха нулевая: приложение молчит
});

test('aec: хлопок — только с запасом ≥ 15 дБ над эхом', async () => {
  for (const [db, n] of [[-13, 0], [-20, 1]]) {
    const s = setupAec(); await s.mic.start();
    s.run({ res: quiet(), echoDb: db }, 300); s.run({ res: clap(s.at()), echoDb: db }, 400);
    assert.equal(s.ev.onset.length, n, `${db} дБ`); if (n) assert.equal(s.ev.onset[0].freq, null);
  }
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

test('aec: шаг слушает, а фильтр не сошёлся — сырой микрофон, но ноты самой игры не слушает; сошёлся — снова AEC', async () => {
  const app = [];
  const s = setupAec({ playlog: { matches: () => false, activeAt: () => app.map((freq) => ({ freq })) }, deps: { fallbackMs: 600 } }); await s.mic.start();
  const still = { res: quiet(), raw: quiet(), echoDb: 0 }, kid = (f) => ({ res: string(f, 0.3), raw: string(f, 0.3), echoDb: 0 });
  s.mic.listening(true);
  // остаток «утонул» в оценке эха — ребёнка не слышно
  s.run(still, 120); s.run(kid(110), 240); s.run(still, 180);
  assert.equal(s.ev.onset.length, 0, 'пока ждём фильтр'); assert.equal(s.mic.aecState().fallback, false);
  s.run(still, 600); assert.equal(s.mic.aecState().fallback, true, 'не дождались — запасной путь');
  s.run({ ...still, raw: string(110, 0.3) }, 300);
  assert.deepEqual(midis(s.ev.onset), [45], 'ребёнок слышен по сырому микрофону');
  s.run(still, 300); app.push(196); s.run({ ...still, raw: string(196, 0.3) }, 300);
  assert.equal(s.ev.onset.filter((o) => o.freq).length, 1, 'это играет само приложение'); app.length = 0;
  s.run(still, 300); const n = s.ev.onset.length;
  s.node.port.onmessage({ data: { type: 'state', state: { delayMs: 100, erleDb: 22, converged: true } } });
  s.run({ ...still, raw: string(110, 0.3) }, 300);
  assert.equal(s.mic.aecState().fallback, false, 'сошёлся — снова AEC'); assert.equal(s.ev.onset.length, n, 'сырой микрофон больше не слушаем');
  // шаг кончился — запасной путь выключен сразу
  s.node.port.onmessage({ data: { type: 'state', state: { delayMs: 100, erleDb: 3, converged: false } } });
  s.run(still, 1800); assert.equal(s.mic.aecState().fallback, true);
  s.mic.listening(false); assert.equal(s.mic.aecState().fallback, false);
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
  const s = setup(); assert.equal(s.mic.frame(), null); await s.mic.start(); s.run(string(330, 1), 120);
  const f = s.mic.frame(); assert.equal(f.rate, SR); assert.equal(f.buf.length, N); assert.ok(Math.max(...f.buf) > 0.4); f.buf.fill(0); assert.ok(Math.max(...s.mic.frame().buf) > 0.4);
  s.mic.mute(); assert.equal(s.mic.frame(), null);
});
test('тюнер: mic.tail(true) ведёт высоту дольше по затухающему хвосту струны (порог ниже), tail(false) — как было', async () => {
  const fading = (f, a = 0.12, k = 0.6) => { let from = null; return (i) => { from ??= i; const t = (i - from) / SR; let v = 0; for (let h = 1; h <= 4; h++) v += (Math.sin(2 * Math.PI * f * h * t + h) / h) * Math.exp(-t * (k + 0.5 * h)); return a * v * Math.min(1, t / 0.003) + quiet()(i); }; };
  const lastNote = async (tail) => {
    const s = setup(); await s.mic.start(); s.run(quiet(), 1500); s.ev.note.length = 0;
    s.mic.tail?.(tail);
    const sig = fading(110); s.run(sig, 7000);
    const ts = s.ev.note.filter((n) => Math.abs(n.freq - 110) < 3).map((n) => n.tMs);
    const junk = s.ev.note.filter((n) => Math.abs(n.freq - 110) >= 3 && Math.abs(n.freq - 220) >= 6);
    assert.ok(junk.length <= 2, `на хвосте не мусор: ${junk.map((n) => Math.round(n.freq))}`);
    return ts.length ? ts.at(-1) - ts[0] : 0;
  };
  const off = await lastNote(false), on = await lastNote(true);
  assert.ok(on > off + 300, `с хвостом ${on} мс, без — ${off} мс`);
});
