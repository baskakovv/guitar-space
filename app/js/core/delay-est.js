// Оценка задержки «опора → микрофон» методом GCC-PHAT на прореженном сигнале (~4 кГц).
// estimateDelay — разовая оценка по целым массивам; createDelayTracker — онлайн-версия для AudioWorklet:
// тяжёлая работа (три БПФ по 4096) разбита на 4 кусочка work(), без выделения памяти после создания.
import { createRealFFT } from './fft.js';

const TARGET_RATE = 4000;
const FRAME_SEC = 0.5; // окно микрофона
const BAND_LO_HZ = 100;
const BAND_HI = 0.45; // верх полосы, доля частоты после прореживания (≈1,8 кГц)
const ACTIVE_RMS2 = 1e-6; // опора громче −60 dBFS
const CONF_MIN = 0.12; // ниже — пик не отличить от шума
const CONF_STRONG = 0.35; // первую оценку при таком пике принимаем сразу

export const decimationFactor = (sr) => Math.max(1, Math.round(sr / TARGET_RATE));

/** ФНЧ (окно Блэкмана) + прореживание в D раз. push пишет в кольцо (маска mask) с позиции at, возвращает число отсчётов. */
export function createDecimator(sr) {
  const D = decimationFactor(sr);
  const taps = 6 * D + 1;
  const M = (taps - 1) / 2;
  const fc = 0.4 / D;
  const h = new Float64Array(taps);
  let sum = 0;
  for (let i = 0; i < taps; i++) {
    const x = i - M;
    const sinc = x === 0 ? 2 * fc : Math.sin(2 * Math.PI * fc * x) / (Math.PI * x);
    const w = 0.42 - 0.5 * Math.cos((2 * Math.PI * i) / (taps - 1)) + 0.08 * Math.cos((4 * Math.PI * i) / (taps - 1));
    h[i] = sinc * w;
    sum += h[i];
  }
  for (let i = 0; i < taps; i++) h[i] /= sum;
  const ring = new Float64Array(taps);
  let w = 0, phase = 0;
  return {
    D,
    rate: sr / D,
    push(x, n, out, mask, at) {
      let c = 0;
      for (let i = 0; i < n; i++) {
        ring[w] = x[i];
        w = w + 1 === taps ? 0 : w + 1;
        if (++phase === D) {
          phase = 0;
          let acc = 0, j = 0; // h симметричен: порядок обхода не важен
          for (let q = w; q < taps; q++) acc += h[j++] * ring[q];
          for (let q = 0; q < w; q++) acc += h[j++] * ring[q];
          out[(at + c) & mask] = acc;
          c++;
        }
      }
      return c;
    },
  };
}

/** Общий движок: окно опоры L+τmax и окно микрофона L, взаимный спектр, PHAT, поиск пика в [0, τmax]. */
function createGcc(rate, maxDelayMs) {
  const tauMax = Math.ceil((maxDelayMs * rate) / 1000);
  let L = 1;
  while (L < FRAME_SEC * rate) L <<= 1;
  let Nf = 1;
  while (Nf < L + tauMax + 2) Nf <<= 1;
  const fft = createRealFFT(Nf);
  const K = Nf / 2 + 1;
  const bufR = new Float64Array(Nf), bufM = new Float64Array(Nf), corr = new Float64Array(Nf);
  const RR = new Float64Array(K), RI = new Float64Array(K), MR = new Float64Array(K), MI = new Float64Array(K);
  const PR = new Float64Array(K), PI = new Float64Array(K);
  const kLo = Math.max(1, Math.ceil((BAND_LO_HZ * Nf) / rate));
  const kHi = Math.min(K - 2, Math.floor(BAND_HI * Nf));
  const nBand = kHi - kLo + 1;
  const guard = Math.max(2, Math.round(rate * 0.001)); // ±1 мс вокруг главного пика
  const peak = { lag: 0, conf: 0, second: 0 };
  let eR = 0, eM = 0;

  const energyOf = (b) => { let s = 0; for (let i = 0; i < Nf; i++) s += b[i] * b[i]; return s; };

  return {
    L, Nf, K, tauMax, bufR, bufM, peak,
    refFFT() { eR = energyOf(bufR); fft.forward(bufR, RR, RI); return eR / (L + tauMax); },
    micFFT() { eM = energyOf(bufM); fft.forward(bufM, MR, MI); return eM / L; },
    /** Нормированный взаимный спектр M·conj(R) этого окна: G ← (1−a)·G + a·S (a=1 — заменить, a<0 — прибавить). */
    accumulate(GR, GI, a) {
      const norm = 1 / Math.sqrt(eR * eM + 1e-30);
      for (let k = kLo; k <= kHi; k++) {
        const sr = (MR[k] * RR[k] + MI[k] * RI[k]) * norm;
        const si = (MI[k] * RR[k] - MR[k] * RI[k]) * norm;
        if (a < 0) { GR[k] += sr; GI[k] += si; } else { GR[k] = (1 - a) * GR[k] + a * sr; GI[k] = (1 - a) * GI[k] + a * si; }
      }
    },
    /** PHAT + обратное БПФ + пик. Пишет в peak: lag (отсчёты, дробный), conf (0..1), second (второй пик). */
    findPeak(GR, GI) {
      PR.fill(0); PI.fill(0);
      for (let k = kLo; k <= kHi; k++) {
        const m = Math.sqrt(GR[k] * GR[k] + GI[k] * GI[k]);
        if (m > 0) { PR[k] = GR[k] / m; PI[k] = GI[k] / m; }
      }
      fft.inverse(PR, PI, corr);
      const scale = Nf / (2 * nBand);
      let best = 0;
      for (let t = 1; t <= tauMax; t++) if (corr[t] > corr[best]) best = t;
      const a = corr[(best - 1 + Nf) % Nf], b = corr[best], c = corr[best + 1];
      const den = a - 2 * b + c;
      const shift = den < 0 ? Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / den)) : 0;
      let second = 0;
      for (let t = 0; t <= tauMax; t++) if (Math.abs(t - best) > guard && corr[t] > second) second = corr[t];
      peak.lag = best + shift;
      peak.conf = b * scale;
      peak.second = second * scale;
      return peak;
    },
  };
}

/** Разовая оценка по целым сигналам. → {delayMs, confidence}; delayMs=null, если опора молчала. */
export function estimateDelay(ref, mic, sampleRate, maxDelayMs = 400) {
  const dr = createDecimator(sampleRate), dm = createDecimator(sampleRate);
  let size = 1;
  while (size < Math.ceil(ref.length / dr.D) + 2) size <<= 1;
  const r = new Float64Array(size), m = new Float64Array(size);
  const n = dr.push(ref, ref.length, r, size - 1, 0);
  dm.push(mic, Math.min(mic.length, ref.length), m, size - 1, 0);
  const g = createGcc(dr.rate, maxDelayMs);
  const GR = new Float64Array(g.K), GI = new Float64Array(g.K);
  const hop = g.L / 2;
  let frames = 0;
  for (let end = g.L + g.tauMax; end <= n; end += hop) {
    g.bufR.fill(0); g.bufR.set(r.subarray(end - g.L - g.tauMax, end));
    g.bufM.fill(0); g.bufM.set(m.subarray(end - g.L, end), g.tauMax);
    if (g.refFFT() < ACTIVE_RMS2 || g.micFFT() < 1e-12) continue;
    g.accumulate(GR, GI, -1);
    frames++;
  }
  if (!frames) return { delayMs: null, confidence: 0 };
  const p = g.findPeak(GR, GI);
  return { delayMs: (Math.max(0, p.lag) * 1000) / dr.rate, confidence: p.conf };
}

/**
 * Онлайн-оценка. pushBlock(ref, mic, n) кормит прореживатели; work() делает один кусочек задания
 * (0: БПФ опоры, 1: БПФ микрофона + сглаживание спектра, 2: PHAT + пик, 3: решение). Вызывать по одному work() на блок.
 * state: {delayMs|null, confidence, raw|null, changed} — changed=true в том work(), где delayMs заметно сдвинулся.
 */
export function createDelayTracker({ sampleRate, maxDelayMs = 400, smoothing = 0.35 } = {}) {
  const dr = createDecimator(sampleRate), dm = createDecimator(sampleRate);
  const g = createGcc(dr.rate, maxDelayMs);
  const need = g.L + g.tauMax;
  let size = 1;
  while (size < need + g.L) size <<= 1;
  const mask = size - 1;
  const ringR = new Float64Array(size), ringM = new Float64Array(size);
  const GR = new Float64Array(g.K), GI = new Float64Array(g.K);
  const hop = g.L / 2;
  let written = 0, nextAt = need, job = -1, end = 0, haveG = false, cand = null;
  const state = { delayMs: null, confidence: 0, raw: null, changed: false, updates: 0 };

  function copy(dst, ring, from, len, at) {
    for (let i = 0; i < len; i++) dst[at + i] = ring[(from + i) & mask];
  }

  function decide(rawMs, conf) {
    state.raw = rawMs;
    state.confidence = conf;
    if (conf < CONF_MIN) return;
    state.updates++;
    const cur = state.delayMs;
    if (cur === null) {
      if (conf >= CONF_STRONG || (cand !== null && Math.abs(rawMs - cand) <= 1.5)) { state.delayMs = rawMs; state.changed = true; cand = null; }
      else cand = rawMs;
    } else if (Math.abs(rawMs - cur) <= 2) {
      state.delayMs = cur + 0.3 * (rawMs - cur);
      cand = null;
    } else if (cand !== null && Math.abs(rawMs - cand) <= 1.5) {
      state.delayMs = rawMs; state.changed = true; cand = null;
    } else cand = rawMs;
  }

  return {
    state,
    rate: dr.rate,
    pushBlock(ref, mic, n) {
      const c = dr.push(ref, n, ringR, mask, written);
      dm.push(mic, n, ringM, mask, written);
      written += c;
      if (job < 0 && written >= nextAt) { job = 0; end = written; nextAt = written + hop; }
    },
    work() {
      state.changed = false;
      if (job < 0) return false;
      if (job === 0) {
        g.bufR.fill(0);
        copy(g.bufR, ringR, end - need, need, 0);
        if (g.refFFT() < ACTIVE_RMS2) { job = -1; return false; } // опора молчит: задержку не по чему мерить
        job = 1;
      } else if (job === 1) {
        g.bufM.fill(0);
        copy(g.bufM, ringM, end - g.L, g.L, g.tauMax);
        if (g.micFFT() < 1e-12) { job = -1; return false; }
        g.accumulate(GR, GI, haveG ? smoothing : 1);
        haveG = true;
        job = 2;
      } else if (job === 2) {
        g.findPeak(GR, GI);
        job = 3;
      } else {
        job = -1;
        decide((Math.max(0, g.peak.lag) * 1000) / dr.rate, g.peak.conf);
        return state.changed;
      }
      return false;
    },
    reset() { haveG = false; cand = null; state.delayMs = null; state.raw = null; state.confidence = 0; GR.fill(0); GI.fill(0); },
  };
}
