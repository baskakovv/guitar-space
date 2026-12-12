// КОПИЯ tests/fixtures/aec-signals.mjs (только генераторы сигналов и buildScenario) для стендов dev/: страница не должна
// импортировать из tests/. При правках фикстуры обновите копию: cp, '../../app/js/' → '../js/', обрезать перед matchOnsets.
// Синтетика для проверки эхоподавления (Task 7b): речь, оркестр, «комната», шум, гитара ребёнка.
// Всё детерминировано по seed. Модуль чистый (без node:*), поэтому его можно открыть и в браузере (dev/aec.html).
import { renderPluck } from '../js/audio/synth.js';
import { midiToFreq } from '../js/core/notes.js';
import { createRealFFT } from '../js/core/fft.js';
import { renderWhoosh } from '../js/core/whoosh.js';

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

/** Регистр ребёнка в сценариях: он играет E4/B3/G3 (64/59/55). Приложение туда не заходит (правило «вместе»):
 *  мелодия — колокольчиком на октаву выше, бас и аккорды — ниже/выше этой полосы (±1 полутон). */
export const KID_REGISTER = [54, 65];
/** Партия оркестра: клик на долю, бас на сильную, колокольчики на октаву выше, щипки G4/B4/C5 (вне регистра ребёнка). */
export function orchestraEvents(r, seconds, { start = 0, force = [], until = seconds - 0.3 } = {}) {
  const tempo = 60 + 20 * r();
  const spb = 60 / tempo;
  const ev = [];
  const bass = [40, 45, 50];
  const bells = [76, 79, 71, 74, 81];
  const plucks = [67, 71, 72];
  for (let b = 0, t = start + 0.2; t < until; b++, t += spb) {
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
const SECS = { erle: 8, doubleTalk: 6, echoOnly: 10, unison: 6.5, delayJump: 8, delay: 4, song: 17, clicks: 18.5, bells: 12, bellMelody: 12, clickTrack: 12 };
/** Окно «шаг слушает» по умолчанию [от, до] (с): в нём mic.listening(true) — фильтр не учится. null — учится всё время. */
const LISTEN = { doubleTalk: [3.5, Infinity], unison: [3.5, Infinity], song: [4, Infinity], clicks: [4, Infinity] };
const SONG_MELODY = [64, 64, 59, 64, 55, 59, 64, 64, 59, 55];

/** Разминка урока перед шагом с микрофоном (0…3,8 с): реплика Аккордия + немного оркестра вне регистра ребёнка. */
function warmupEvents(r) {
  const ev = [];
  const spb = 60 / (70 + 20 * r());
  for (let b = 0, t = 0.5; t < 3.8; b++, t += spb) {
    ev.push({ t, kind: 'click', accent: b % 4 === 0 });
    if (b % 2 === 0) ev.push({ t, kind: 'pluck', midi: [40, 45, 50][b % 3], gain: 0.25, dur: 1.0 });
    if (r() < 0.6) ev.push({ t: t + spb / 2, kind: 'bell', midi: [76, 79, 71, 74][Math.floor(r() * 4)], gain: 0.22, dur: 0.6 });
  }
  return ev;
}

/**
 * buildScenario(kind, seed, opts) → {sr, n, ref, mic, echo, near, noise, notes, nearEvents, room, delayAt(t), listen, messages(q)}
 * kind:
 *  'erle' (8 с речь+оркестр, ребёнка нет), 'doubleTalk' (6 с + щипок E4 −6 дБ в 4,0 с), 'echoOnly' (10 с, мягкое
 *  ограничение, ребёнка нет), 'unison' (колокольчик E5 + ребёнок E4 в 4,0 с; затем отдельно E5 и щипок E4 приложения —
 *  единственный звук приложения в регистре ребёнка: проверка правила playlog), 'delayJump' (120→160 мс в 3 с), 'delay' (4 с),
 *  'song' (17 с: разминка, с 4 с шаг слушает — отсчёт, мелодия колокольчиком на октаву выше, бас, щелчки; ребёнок играет
 *  10 нот E4/B3/G3 в долю ±40 мс), 'clicks' (15 с: разминка, с 4 с метроном, ребёнок играет РОВНО на 10 щелчков ±25 мс),
 *  узкополосная опора без ребёнка: 'bells' (повтор E5), 'bellMelody' (мелодия колокольчиком), 'clickTrack' (щелчки).
 * opts: sr, delayMs, tailMs, drrDb, whoosh (время «вжуха», с), relDb (уровень ребёнка к эху, ±3 дБ разброс в song/clicks),
 *  listen ([от, до] с или null), noiseDb.
 */
export function buildScenario(kind, seed, opts = {}) {
  const sr = opts.sr ?? 48000;
  const r = rng(seed * 7919 + kind.length * 104729 + kind.charCodeAt(0));
  const secs = SECS[kind];
  if (!secs) throw new Error(`Нет сценария ${kind}`);
  const n = pad(secs, sr);
  const room = {
    delayMs: opts.delayMs ?? (kind === 'delayJump' ? 120 : Math.round(30 + 220 * r())),
    tailMs: opts.tailMs ?? Math.round(60 + 90 * r()),
    gain: 0.5 + 0.5 * r(),
  };
  const ir = makeRoomIR(sr, r, { tailMs: room.tailMs, drrDb: opts.drrDb ?? 8 });
  const narrow = kind === 'bells' || kind === 'bellMelody' || kind === 'clickTrack';
  const voice = narrow ? new Float64Array(0) : speechLike(sr, kind === 'song' || kind === 'clicks' ? 3.4 : secs, r, { rms: 0.1 });
  const force = [];
  if (kind === 'echoOnly') {
    for (const t of [1.1, 3.7, 6.3, 8.9]) force.push({ t, kind: 'pluck', midi: 76, gain: 0.3, dur: 1.2 });
    for (const t of [2.3, 5.1, 7.7]) force.push({ t, kind: 'pluck', midi: 67, gain: 0.3, dur: 1.2 });
  }
  let events;
  const kid = []; // {t, midi, relDb, win}
  if (kind === 'song') {
    const spb = 60 / (66 + 12 * r());
    events = warmupEvents(r);
    const t0 = 4.2;
    for (let b = 0; b < 4 + SONG_MELODY.length; b++) {
      const t = t0 + b * spb;
      events.push({ t, kind: 'click', accent: b % 4 === 0 });
      if (b % 2 === 0) events.push({ t, kind: 'pluck', midi: [40, 45, 50, 45][(b / 2) % 4], gain: 0.25, dur: 1.2 });
      if (b >= 4) {
        const m = SONG_MELODY[b - 4];
        events.push({ t, kind: 'bell', midi: m + 12, gain: 0.25, dur: 0.7 }); // правило «вместе»: на октаву выше
        kid.push({ t: t + ((r() - 0.5) * 2 * 40) / 1000, midi: m, relDb: (opts.relDb ?? -6) + (r() - 0.5) * 6, win: 0.5 });
      }
    }
  } else if (kind === 'clicks') {
    const spb = 60 / (60 + 30 * r());
    events = warmupEvents(r);
    const t0 = 4.2;
    for (let b = 0; b < 14; b++) {
      const t = t0 + b * spb;
      events.push({ t, kind: 'click', accent: b % 4 === 0 });
      // уровень ребёнка — к эху ЭТОГО щелчка (оно приходит через задержку), окно 0,1 с
      // но не тише −36 dBFS: щелчок бывает очень тихим, а проверяем здесь щелчки, а не порог слышимости
      if (b >= 4) kid.push({ t: t + ((r() - 0.5) * 2 * 25) / 1000, midi: [64, 59, 55][Math.floor(r() * 3)], relDb: (opts.relDb ?? -6) + (r() - 0.5) * 6, win: 0.1, ref: t + room.delayMs / 1000, minDbfs: opts.minChildDbfs ?? -36 });
    }
  } else if (kind === 'bells') {
    events = [];
    const gap = 0.5 + 0.3 * r();
    for (let t = 0.3; t < secs - 0.8; t += gap) events.push({ t, kind: 'bell', midi: 76, gain: 0.3, dur: 0.7 });
  } else if (kind === 'bellMelody') {
    events = [];
    for (let t = 0.3; t < secs - 0.8; t += 0.45 + 0.35 * r()) events.push({ t, kind: 'bell', midi: [72, 74, 76, 77, 79, 81][Math.floor(r() * 6)], gain: 0.25, dur: 0.7 });
  } else if (kind === 'clickTrack') {
    events = [];
    const spb = 60 / (80 + 30 * r());
    for (let b = 0, t = 0.3; t < secs - 0.3; b++, t += spb) events.push({ t, kind: 'click', accent: b % 4 === 0 });
  } else {
    events = orchestraEvents(r, secs, { force });
  }
  if (kind === 'unison') {
    // до 3,4 с обычный звук приложения (схождение), затем тишина, кроме контрольных нот
    events = events.filter((e) => e.t < 3.4);
    events.push({ t: 4.0, kind: 'bell', midi: 76, gain: 0.3, dur: 0.8 });
    events.push({ t: 5.0, kind: 'bell', midi: 76, gain: 0.3, dur: 0.8 });
    events.push({ t: 5.7, kind: 'pluck', midi: 64, gain: 0.3, dur: 0.6 }); // нота приложения в регистре ребёнка
    for (let i = 0; i < voice.length; i++) if (i > 3.4 * sr) voice[i] = 0;
  }
  events.sort((a, b) => a.t - b.t);
  const orch = renderEvents(sr, n, events, r);
  const refRaw = new Float64Array(n);
  for (let i = 0; i < n; i++) refRaw[i] = (i < voice.length ? voice[i] : 0) + orch.sig[i];
  if (opts.whoosh != null) { // «вжух» проверки звука или начала урока: opts.whoosh — время начала, с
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
  const addNear = (t, midi, relDb, win = 0.5, refT = t, minDbfs = -Infinity) => {
    const buf = renderAppPluck(sr, midiToFreq(midi), r, 1, 1.5);
    const i0 = Math.round(t * sr), w = Math.round(win * sr), j0 = Math.round(refT * sr);
    const eE = energy(echo, j0, j0 + w) / w;
    const nE = energy(buf, 0, w) / w;
    const k = Math.sqrt(Math.max(Math.max(eE, 1e-8) * Math.pow(10, relDb / 10), Math.pow(10, minDbfs / 10)) / nE);
    for (let i = 0; i < buf.length && i0 + i < n; i++) near[i0 + i] += k * buf[i];
    nearEvents.push({ t, midi, freq: midiToFreq(midi) });
  };
  if (kind === 'doubleTalk') addNear(4.0, 64, opts.relDb ?? -6);
  if (kind === 'unison') addNear(4.03, 64, opts.relDb ?? -6);
  for (const k of kid) addNear(k.t, k.midi, k.relDb, k.win, k.ref, k.minDbfs);

  const nz = noise(n, r, opts.noiseDb ?? -60);
  const mic = new Float64Array(n);
  for (let i = 0; i < n; i++) mic[i] = echo[i] + near[i] + nz[i];
  const delayAt = kind === 'delayJump' ? (t) => (t < 3 ? 120 : 160) : () => room.delayMs;
  const listen = opts.listen !== undefined ? opts.listen : LISTEN[kind] ?? null;
  return {
    kind, seed, sr, n, room, delayAt, ir, listen,
    ref: f32(ref), mic: f32(mic), echo, near, noise: nz,
    notes: orch.notes, nearEvents,
    /** Сообщения ворклету {sample, data}: шаг начал/кончил слушать (сэмплы кратны кванту q). */
    messages(q = 128) {
      if (!listen) return [];
      const at = (t) => Math.round((t * sr) / q) * q;
      const out = [{ sample: at(listen[0]), data: { type: 'learn', on: false } }];
      if (Number.isFinite(listen[1]) && listen[1] * sr < n) out.push({ sample: at(listen[1]), data: { type: 'learn', on: true } });
      return out;
    },
  };
}
