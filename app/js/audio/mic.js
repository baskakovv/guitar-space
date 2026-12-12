// Микрофон: события note / onset / level. Анализ — AnalyserNode + setInterval(30 мс).
import { detectPitch, rms as calcRms } from '../core/pitch.js';
import { createOnsetDetector } from '../core/onset.js';
import { createBus, noteFromFreq } from './mic-bus.js';

const INTERVAL_MS = 30;
const NOTE_CLARITY = 0.85;
const NOTE_RMS = 0.008;
const STABLE_CENTS = 30;
const ONSET_TIMEOUT_MS = 150;

export function createMic(ctx, deps = {}) {
  const now = deps.now ?? (() => performance.now());
  const setIv = deps.setInterval ?? ((f, ms) => setInterval(f, ms));
  const bus = createBus();
  let startPromise = null;
  let timer = null;
  let pending = null; // { t0, rms, last: freq|null }

  const mic = {
    state: 'off',
    muted: false,
    stream: null,
    on: bus.on,
    mute() { mic.muted = true; pending = null; },
    unmute() { mic.muted = false; },
    start() {
      startPromise ??= doStart();
      return startPromise;
    },
  };

  async function doStart() {
    let stream = null;
    try {
      const md = globalThis.navigator?.mediaDevices;
      if (!md?.getUserMedia) return (mic.state = 'unavailable');
      stream = await md.getUserMedia({
        audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      });
      try { if (ctx.state !== 'running') await ctx.resume(); } catch { /* ignore */ }
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 4096;
      src.connect(analyser);
      mic.stream = stream;
      const buf = new Float32Array(analyser.fftSize);
      const detect = createOnsetDetector();
      timer = setIv(() => tick(analyser, buf, detect), INTERVAL_MS);
      return (mic.state = 'ok');
    } catch (e) {
      try { stream?.getTracks().forEach((t) => t.stop()); } catch { /* ignore */ }
      mic.stream = null;
      const name = e?.name;
      return (mic.state = name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'unavailable');
    }
  }

  function tick(analyser, buf, detect) {
    if (ctx.state !== 'running') return;
    analyser.getFloatTimeDomainData(buf);
    const tMs = now();
    const r = calcRms(buf);
    bus.emit('level', { rms: r });
    // детектор обновляем всегда, чтобы база не «залипала» во время приглушения
    const attack = detect(r, tMs);
    if (mic.muted) return;

    let p = null;
    if (r > NOTE_RMS) {
      p = detectPitch(buf, ctx.sampleRate);
      if (p && !(p.clarity > NOTE_CLARITY)) p = null;
    }
    if (p) bus.emit('note', { ...noteFromFreq(p.freq), clarity: p.clarity, rms: r, tMs });

    if (attack) {
      // новая атака, пока прежняя не завершена: сначала выдаём прежнюю
      if (pending) bus.emit('onset', { tMs: pending.t0, freq: pending.last, rms: pending.rms });
      pending = { t0: tMs, rms: r, last: null };
    }
    if (!pending) return;
    if (p) {
      const prev = pending.last;
      if (prev && Math.abs(1200 * Math.log2(p.freq / prev)) <= STABLE_CENTS) {
        bus.emit('onset', { tMs: pending.t0, freq: p.freq, rms: pending.rms });
        pending = null;
        return;
      }
      pending.last = p.freq;
    } else {
      pending.last = null; // «2 кадра подряд»
    }
    if (tMs - pending.t0 >= ONSET_TIMEOUT_MS) {
      bus.emit('onset', { tMs: pending.t0, freq: null, rms: pending.rms });
      pending = null;
    }
  }

  return mic;
}
