// Синтетика для проверки эхоподавления (Task 7b): речь, оркестр, «комната», шум, гитара ребёнка.
// Всё детерминировано по seed. Модуль чистый (без node:*), поэтому его можно открыть и в браузере (dev/aec.html).
import { renderPluck } from '../../app/js/audio/synth.js';
import { midiToFreq } from '../../app/js/core/notes.js';
import { createRealFFT } from '../../app/js/core/fft.js';
import { renderWhoosh } from '../../app/js/core/whoosh.js';

// ---------- случайность ----------
export function rng(seed) { // mulberry32
  let a = (seed >>> 0) || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function gauss(r) {
  let u = 0;
  while (u === 0) u = r();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r());
}
/** renderPluck берёт шум из Math.random: на время вызова подменяем его генератором с seed. */
function seeded(r, fn) {
  const orig = Math.random;
  Math.random = r;
  try { return fn(); } finally { Math.random = orig; }
}

// ---------- источники ----------
/** Речеподобный сигнал: импульсы 120–220 Гц с плавающей высотой, три форманты, слоги, паузы между «словами». */
export function speechLike(sr, seconds, r, { rms = 0.1 } = {}) {
  const n = Math.round(sr * seconds);
  const out = new Float64Array(n);
  let t = Math.floor(sr * 0.05 * r());
  let f0 = 120 + 100 * r();
  let phase = 0, glot = 0;
  const y1 = [0, 0, 0], y2 = [0, 0, 0];
  while (t < n) {
    const wordEnd = Math.min(n, t + Math.floor(sr * (0.35 + 0.6 * r())));
    while (t < wordEnd) {
      const len = Math.min(wordEnd - t, Math.floor(sr * (0.12 + 0.14 * r())));
      const f0b = Math.min(220, Math.max(120, f0 + (r() - 0.5) * 70));
      const F = [280 + 520 * r(), 850 + 1350 * r(), 2200 + 800 * r()];
      const BW = [70 + 50 * r(), 90 + 80 * r(), 150 + 120 * r()];
      const a1 = [], a2 = [], g = [];
      for (let k = 0; k < 3; k++) {
        const R = Math.exp((-Math.PI * BW[k]) / sr);
        a1.push(2 * R * Math.cos((2 * Math.PI * F[k]) / sr)); a2.push(-R * R); g.push(1 - R);
      }
      const voiced = r() > 0.12;
      const amp = 0.6 + 0.4 * r();
      const att = Math.floor(sr * 0.025), rel = Math.floor(sr * 0.04);
      for (let i = 0; i < len; i++) {
        const f = f0 + ((f0b - f0) * i) / len;
        phase += f / sr;
        let src;
        if (voiced) {
          let pulse = 0;
          if (phase >= 1) { phase -= 1; pulse = 1; }
          glot = 0.92 * glot + pulse; // наклон спектра голосовой щели
          src = glot + 0.03 * gauss(r);
        } else src = 0.3 * gauss(r);
        const env = amp * Math.min(1, i / att, (len - i) / rel);
        let x = src * env;
        for (let k = 0; k < 3; k++) {
          const y = g[k] * x + a1[k] * y1[k] + a2[k] * y2[k];
          y2[k] = y1[k]; y1[k] = y; x = y;
        }
        out[t + i] = x;
      }
      f0 = f0b;
      t += len;
    }
    t = wordEnd + Math.floor(sr * (0.15 + 0.4 * r()));
  }
  let s = 0, c = 0;
  for (let i = 0; i < n; i++) if (Math.abs(out[i]) > 1e-6) { s += out[i] * out[i]; c++; }
  const k = c ? rms / Math.sqrt(s / c) : 0;
  for (let i = 0; i < n; i++) out[i] *= k;
  return out;
}

/** Колокольчик как synth.bell: треугольник f + синус 2f (×0,25), атака 8 мс, экспоненциальный спад до 0,0001 к dur. */
export function renderBell(sr, freq, gain = 0.25, dur = 0.7) {
  const n = Math.round(sr * (dur + 0.02));
  const out = new Float64Array(n);
  const att = 0.008;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const p = (freq * t) % 1;
    const tri = 4 * Math.abs(p - 0.5) - 1;
    const env = t < att ? gain * (t / att) : gain * Math.pow(0.0001 / gain, Math.min(1, (t - att) / (dur - att)));
    out[i] = env * (tri + 0.25 * Math.sin(2 * Math.PI * 2 * freq * t));
  }
  return out;
}

/** Щипок как synth.pluck: Karplus–Strong, атака 3 мс, ровно до dur−0,15, затем спад до нуля. */
export function renderAppPluck(sr, freq, r, gain = 0.3, dur = 1.2) {
  const buf = seeded(r, () => renderPluck(freq, sr, Math.min(1.8, dur)));
  const n = buf.length;
  const out = new Float64Array(n);
  const hold = Math.max(0.05, dur - 0.15);
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const env = t < 0.003 ? t / 0.003 : t < hold ? 1 : Math.max(0, 1 - (t - hold) / 0.15);
    out[i] = gain * env * buf[i];
  }
  return out;
}

export function renderClick(sr, accent = false) {
  const n = Math.round(sr * 0.07);
  const out = new Float64Array(n);
  const f = accent ? 1500 : 1000, peak = accent ? 0.35 : 0.2;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    const env = t < 0.002 ? peak * (t / 0.002) : peak * Math.pow(0.0001 / peak, Math.min(1, (t - 0.002) / 0.048));
    out[i] = env * Math.sin(2 * Math.PI * f * t);
  }
  return out;
}

/** Партия оркестра: клик на долю, бас на сильную, колокольчики на октаву выше, щипки E4/G3/B3. */
export function orchestraEvents(r, seconds, { start = 0, force = [] } = {}) {
  const tempo = 60 + 20 * r();
  const spb = 60 / tempo;
  const ev = [];
  const bass = [40, 45, 50];
  const bells = [76, 79, 71, 74, 81];
  const plucks = [64, 55, 59];
  for (let b = 0, t = start + 0.2; t < seconds - 0.3; b++, t += spb) {
    ev.push({ t, kind: 'click', accent: b % 4 === 0 });
    if (b % 4 === 0) ev.push({ t, kind: 'pluck', midi: bass[Math.floor(r() * 3)], gain: 0.25, dur: 1.2 });
    if (r() < 0.55) ev.push({ t: t + (r() < 0.3 ? spb / 2 : 0), kind: 'bell', midi: bells[Math.floor(r() * bells.length)], gain: 0.25, dur: 0.7 });
    if (r() < 0.35) ev.push({ t, kind: 'pluck', midi: plucks[Math.floor(r() * plucks.length)], gain: 0.3, dur: 1.2 });
  }
  for (const f of force) ev.push(f);
  return ev.sort((a, b) => a.t - b.t);
}

/** Рендер событий в буфер длины n; возвращает {sig, notes} — notes для playlog: {freq, t, dur}. */
export function renderEvents(sr, n, events, r) {
  const sig = new Float64Array(n);
  const notes = [];
  for (const e of events) {
    let buf;
    if (e.kind === 'click') { buf = renderClick(sr, e.accent); notes.push({ freq: e.accent ? 1500 : 1000, t: e.t, dur: 0.05 }); }
    else if (e.kind === 'bell') { buf = renderBell(sr, midiToFreq(e.midi), e.gain, e.dur); notes.push({ freq: midiToFreq(e.midi), t: e.t, dur: e.dur }); }
    else { buf = renderAppPluck(sr, midiToFreq(e.midi), r, e.gain, e.dur); notes.push({ freq: midiToFreq(e.midi), t: e.t, dur: e.dur }); }
    const i0 = Math.round(e.t * sr);
    for (let i = 0; i < buf.length && i0 + i < n; i++) if (i0 + i >= 0) sig[i0 + i] += buf[i];
  }
  return { sig, notes };
}

// ---------- комната ----------
/** Импульсная характеристика без начальной задержки: прямой звук 1, 4 ранних отражения, шумовой хвост с T60 = tailMs. */
export function makeRoomIR(sr, r, { tailMs = 100, drrDb = 8 } = {}) {
  const len = Math.ceil((sr * tailMs) / 1000);
  const h = new Float64Array(len);
  h[0] = 1;
  for (let i = 0; i < 4; i++) {
    const pos = Math.floor(sr * (0.0015 + 0.0165 * r()));
    h[pos] += (r() < 0.5 ? -1 : 1) * (0.12 + 0.2 * r());
  }
  const from = Math.floor(sr * 0.002);
  const tail = new Float64Array(len);
  let e = 0;
  for (let i = from; i < len; i++) { const v = gauss(r) * Math.exp((-6.9078 * i) / len); tail[i] = v; e += v * v; }
  const k = Math.sqrt(Math.pow(10, -drrDb / 10) / e);
  for (let i = from; i < len; i++) h[i] += k * tail[i];
  return h;
}

/** Линейная свёртка (overlap-add через БПФ), результат той же длины, что x. */
export function convolve(x, h) {
  const n = x.length;
  const L = 8192;
  let N = 1;
  while (N < L + h.length - 1) N <<= 1;
  const fft = createRealFFT(N);
  const K = N / 2 + 1;
  const HR = new Float64Array(K), HI = new Float64Array(K), XR = new Float64Array(K), XI = new Float64Array(K);
  const buf = new Float64Array(N);
  buf.set(h);
  fft.forward(buf, HR, HI);
  const out = new Float64Array(n);
  for (let s = 0; s < n; s += L) {
    buf.fill(0);
    for (let i = 0; i < L && s + i < n; i++) buf[i] = x[s + i];
    fft.forward(buf, XR, XI);
    for (let k = 0; k < K; k++) {
      const a = XR[k], b = XI[k];
      XR[k] = a * HR[k] - b * HI[k]; XI[k] = a * HI[k] + b * HR[k];
    }
    fft.inverse(XR, XI, buf);
    for (let i = 0; i < N && s + i < n; i++) out[s + i] += buf[i];
  }
  return out;
}

/** Эхо: задержка + свёртка с комнатой + усиление (+ мягкое ограничение около −3 dBFS по желанию). */
export function roomEcho(ref, sr, ir, { delayMs, gain = 0.7, softClip = false }) {
  const d = Math.round((sr * delayMs) / 1000);
  const wet = convolve(ref, ir);
  const out = new Float64Array(ref.length);
  for (let i = d; i < out.length; i++) out[i] = gain * wet[i - d];
  if (softClip) {
    const T = Math.pow(10, -3 / 20);
    for (let i = 0; i < out.length; i++) out[i] = T * Math.tanh(out[i] / T);
  }
  return out;
}

export function noise(n, r, dbfs = -60) {
  const a = Math.pow(10, dbfs / 20);
  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) out[i] = a * gauss(r);
  return out;
}

// ---------- метрики ----------
export function energy(x, i0 = 0, i1 = x.length) {
  let s = 0;
  for (let i = Math.max(0, i0); i < Math.min(x.length, i1); i++) s += x[i] * x[i];
  return s;
}
export const db = (num, den) => 10 * Math.log10((num + 1e-20) / (den + 1e-20));
export const cents = (f, ref) => 1200 * Math.log2(f / ref);

const pad = (sec, sr, blk = 512) => Math.ceil((sec * sr) / blk) * blk;
const f32 = (a) => Float32Array.from(a);

// ---------- сценарии ----------
/**
 * buildScenario(kind, seed, {sr, delayMs, tailMs}) → {sr, n, ref, mic, echo, near, noise, notes, nearEvents, room, delayAt(t)}
 * kind: 'erle' (5 с речь+оркестр), 'doubleTalk' (6 с + щипок E4 −6 дБ в 4,0 с), 'echoOnly' (10 с, мягкое ограничение),
 * 'unison' (колокольчик E5 + ребёнок E4 в 4,0 с; затем отдельно E5 и E4 приложения), 'delayJump' (120→160 мс в 3 с), 'delay' (4 с).
 */
export function buildScenario(kind, seed, opts = {}) {
  const sr = opts.sr ?? 48000;
  const r = rng(seed * 7919 + kind.length * 104729 + kind.charCodeAt(0));
  const secs = { erle: 8, doubleTalk: 6, echoOnly: 10, unison: 6.5, delayJump: 8, delay: 4 }[kind];
  if (!secs) throw new Error(`Нет сценария ${kind}`);
  const n = pad(secs, sr);
  const room = {
    delayMs: opts.delayMs ?? (kind === 'delayJump' ? 120 : Math.round(30 + 220 * r())),
    tailMs: opts.tailMs ?? Math.round(60 + 90 * r()),
    gain: 0.5 + 0.5 * r(),
  };
  const ir = makeRoomIR(sr, r, { tailMs: room.tailMs, drrDb: opts.drrDb ?? 8 });
  const voice = speechLike(sr, secs, r, { rms: 0.1 });
  const force = [];
  if (kind === 'echoOnly') {
    for (const t of [1.1, 3.7, 6.3, 8.9]) force.push({ t, kind: 'pluck', midi: 64, gain: 0.3, dur: 1.2 });
    for (const t of [2.3, 5.1, 7.7]) force.push({ t, kind: 'pluck', midi: 55, gain: 0.3, dur: 1.2 });
  }
  let events = orchestraEvents(r, secs, { force });
  if (kind === 'unison') {
    // до 3,6 с обычный шум приложения (схождение), затем тишина, кроме контрольных нот
    events = events.filter((e) => e.t < 3.4);
    events.push({ t: 4.0, kind: 'bell', midi: 76, gain: 0.3, dur: 0.8 });
    events.push({ t: 5.0, kind: 'bell', midi: 76, gain: 0.3, dur: 0.8 });
    events.push({ t: 5.7, kind: 'pluck', midi: 64, gain: 0.3, dur: 0.6 });
    for (let i = 0; i < voice.length; i++) if (i > 3.4 * sr) voice[i] = 0;
  }
  const orch = renderEvents(sr, n, events, r);
  const refRaw = new Float64Array(n);
  for (let i = 0; i < n; i++) refRaw[i] = (i < voice.length ? voice[i] : 0) + orch.sig[i];
  if (opts.whoosh != null) { // «вжух» проверки звука: opts.whoosh — время начала, с
    const w = renderWhoosh(sr), i0 = Math.round(opts.whoosh * sr);
    for (let i = 0; i < w.length && i0 + i < n; i++) refRaw[i0 + i] += w[i];
  }
  let peak = 0;
  for (let i = 0; i < n; i++) peak = Math.max(peak, Math.abs(refRaw[i]));
  const scale = peak > 0.9 ? 0.9 / peak : 1;
  const ref = new Float64Array(n);
  for (let i = 0; i < n; i++) ref[i] = refRaw[i] * scale;

  let echo;
  if (kind === 'delayJump') {
    const a = roomEcho(ref, sr, ir, { delayMs: 120, gain: room.gain });
    const b = roomEcho(ref, sr, ir, { delayMs: 160, gain: room.gain });
    const tj = Math.round(3 * sr), xf = Math.round(0.005 * sr);
    echo = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const w = i < tj ? 0 : i >= tj + xf ? 1 : (i - tj) / xf;
      echo[i] = (1 - w) * a[i] + w * b[i];
    }
  } else if (kind === 'echoOnly') {
    // мягкое ограничение: громкость подобрана так, чтобы пики эха доходили до 1,0 до ограничения
    const lin = roomEcho(ref, sr, ir, { delayMs: room.delayMs, gain: 1 });
    let p = 0;
    for (let i = 0; i < n; i++) p = Math.max(p, Math.abs(lin[i]));
    room.gain = 1 / p;
    const T = Math.pow(10, -3 / 20);
    echo = lin.map((v) => T * Math.tanh((v * room.gain) / T));
  } else {
    echo = roomEcho(ref, sr, ir, { delayMs: room.delayMs, gain: room.gain });
  }

  const near = new Float64Array(n);
  const nearEvents = [];
  const addNear = (t, midi, relDb) => {
    const buf = renderAppPluck(sr, midiToFreq(midi), r, 1, 1.5);
    const i0 = Math.round(t * sr), w = Math.round(0.5 * sr);
    const eE = energy(echo, i0, i0 + w) / w;
    const nE = energy(buf, 0, w) / w;
    const k = Math.sqrt((eE * Math.pow(10, relDb / 10)) / nE);
    for (let i = 0; i < buf.length && i0 + i < n; i++) near[i0 + i] += k * buf[i];
    nearEvents.push({ t, midi, freq: midiToFreq(midi) });
  };
  if (kind === 'doubleTalk') addNear(4.0, 64, -6);
  if (kind === 'unison') addNear(4.03, 64, -6);

  const nz = noise(n, r, -60);
  const mic = new Float64Array(n);
  for (let i = 0; i < n; i++) mic[i] = echo[i] + near[i] + nz[i];
  const delayAt = kind === 'delayJump' ? (t) => (t < 3 ? 120 : 160) : () => room.delayMs;
  return {
    kind, seed, sr, n, room, delayAt, ir,
    ref: f32(ref), mic: f32(mic), echo, near, noise: nz,
    notes: orch.notes, nearEvents,
  };
}

// ---------- обвязка: ворклет в Node и createMic на подставных анализаторах ----------
let Processor = null;
export async function loadWorklet() {
  if (Processor) return Processor;
  if (!globalThis.AudioWorkletProcessor) {
    globalThis.AudioWorkletProcessor = class {
      constructor() { const sent = []; this.port = { sent, onmessage: null, postMessage: (m) => sent.push(m) }; }
    };
  }
  globalThis.registerProcessor ??= (name, cls) => { (globalThis.__aecRegistered ??= {})[name] = cls; };
  globalThis.sampleRate ??= 48000;
  globalThis.currentTime ??= 0;
  await import('../../app/worklets/aec-processor.js');
  Processor = globalThis.__aecRegistered.aec;
  return Processor;
}

/** Прогон ворклета квантами по 128: {res, echo, states:[{sample, state}], maxQuantumMs}. */
export async function runWorklet(mic, ref, sr, { quantum = 128, maxDelayMs = 400, timing = false, messages = [], tune } = {}) {
  const Cls = await loadWorklet();
  globalThis.sampleRate = sr;
  const proc = new Cls({ numberOfInputs: 2, numberOfOutputs: 2, processorOptions: { maxDelayMs, tune } });
  const n = mic.length;
  const res = new Float32Array(n), echo = new Float32Array(n);
  const inM = new Float32Array(quantum), inR = new Float32Array(quantum);
  const o0 = new Float32Array(quantum), o1 = new Float32Array(quantum);
  const inputs = [[inM], [inR]], outputs = [[o0], [o1]];
  const states = [];
  const times = timing ? [] : null;
  for (let i = 0; i + quantum <= n; i += quantum) {
    for (const m of messages) if (m.sample === i) proc.port.onmessage?.({ data: m.data });
    inM.set(mic.subarray(i, i + quantum));
    inR.set(ref.subarray(i, i + quantum));
    globalThis.currentTime = i / sr;
    const t0 = timing ? performance.now() : 0;
    proc.process(inputs, outputs, {});
    if (timing) times.push(performance.now() - t0);
    res.set(o0, i); echo.set(o1, i);
    while (proc.port.sent.length) states.push({ sample: i + quantum, data: proc.port.sent.shift() });
  }
  return { res, echo, states, times, proc };
}

/**
 * Настоящий createMic на подставном AudioContext: анализаторы читают выходы ворклета (res/echo) и сырой микрофон.
 * Тик каждые 30 мс модельного времени. Возвращает события {onset, note, level} и сам mic.
 */
export async function runMicPipeline({ sr, raw, res, echo, states = [], playlog = null, headphones = false, tickMs = 30, withAec = true }) {
  const { createMic } = await import('../../app/js/audio/mic.js');
  let pos = 0;
  const streamOf = (from) => {
    if (!from) return null;
    if (from.node.kind === 'src') return raw;
    if (from.node.kind === 'aec') return from.out === 0 ? res : echo;
    return null;
  };
  const node = (kind) => ({
    kind, edges: [],
    connect(dest, out = 0, inp = 0) { this.edges.push({ dest, out, inp }); if (dest?.isAnalyser) dest.from = { node: this, out }; return dest; },
    disconnect() {},
  });
  const ctx = {
    state: 'running', sampleRate: sr, outputLatency: 0, baseLatency: 0,
    get currentTime() { return pos / sr; },
    resume: async () => {},
    audioWorklet: withAec ? { addModule: async () => {} } : undefined,
    createMediaStreamSource: () => node('src'),
    createAnalyser: () => {
      const a = {
        isAnalyser: true, fftSize: 2048, from: null,
        getFloatTimeDomainData(buf) {
          const s = streamOf(a.from);
          for (let i = 0; i < buf.length; i++) { const j = pos - buf.length + i; buf[i] = s && j >= 0 && j < s.length ? s[j] : 0; }
        },
      };
      return a;
    },
  };
  let worklet = null;
  class FakeWorklet {
    constructor(c, name, options) {
      this.kind = 'aec'; this.name = name; this.options = options; this.edges = []; worklet = this;
      this.port = { onmessage: null, sent: [], postMessage: (m) => this.port.sent.push(m) };
    }
    connect(dest, out = 0, inp = 0) { return node('x').connect.call(this, dest, out, inp); }
  }
  const master = node('master');
  Object.defineProperty(globalThis, 'navigator', { value: { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [] }) } }, configurable: true, writable: true });
  let tickFn = null;
  const mic = createMic(ctx, {
    reference: withAec ? master : undefined, playlog, headphones: () => headphones,
    AudioWorkletNode: withAec ? FakeWorklet : undefined, workletUrl: 'aec-processor.js',
    now: () => (pos / sr) * 1000, setInterval: (f) => { tickFn = f; return 1; },
  });
  const ev = { onset: [], note: [], level: [] };
  for (const k of Object.keys(ev)) mic.on(k, (e) => ev[k].push(e));
  await mic.start();
  const step = Math.round((sr * tickMs) / 1000);
  let si = 0;
  for (pos = step; pos <= res.length; pos += step) {
    while (worklet && si < states.length && states[si].sample <= pos) worklet.port.onmessage?.({ data: states[si++].data });
    tickFn();
  }
  return { ...ev, mic, worklet, master };
}

/** Онсеты, совпавшие с нотами ребёнка (±150 мс, ±30 центов) и все прочие. */
export function classifyOnsets(onsets, nearEvents, { latencyToleranceMs = 150, cents: c = 30 } = {}) {
  const hits = [], other = [];
  for (const o of onsets) {
    const m = nearEvents.find((e) => Math.abs(o.tMs - e.t * 1000) <= latencyToleranceMs + 60 && o.freq && Math.abs(cents(o.freq, e.freq)) <= c);
    (m ? hits : other).push(o);
  }
  return { hits, other };
}
