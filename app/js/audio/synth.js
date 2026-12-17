import { midiToFreq } from '../core/notes.js';
import { renderWhoosh } from '../core/whoosh.js';
import { leadMidi } from './playlog.js';
import { getMaster } from './context.js';

export const PLUCK_SECONDS = 1.8;

// Karplus–Strong с точной настройкой: петля = целая линия задержки N
// + полсэмпла усредняющего фильтра + дробная задержка (all-pass 1-го порядка).
// Чистая функция (без AudioContext), результат нормирован по пику.
export function renderPluck(freq, sampleRate, seconds = PLUCK_SECONDS, decay = 0.996) {
  const len = Math.floor(sampleRate * seconds);
  const out = new Float32Array(len);
  const D = sampleRate / freq;
  const N = Math.max(2, Math.floor(D - 1));
  const d = D - 0.5 - N; // дробная часть, [0.5, 1.5)
  const C = (1 - d) / (1 + d);
  for (let i = 0; i <= N && i < len; i++) out[i] = Math.random() * 2 - 1;
  let apIn = 0, apOut = 0;
  for (let i = N + 1; i < len; i++) {
    const avg = 0.5 * (out[i - N] + out[i - N - 1]);
    const y = C * avg + apIn - C * apOut;
    apIn = avg; apOut = y;
    out[i] = decay * y;
  }
  let peak = 0;
  for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(out[i]));
  if (peak > 0) for (let i = 0; i < len; i++) out[i] /= peak;
  return out;
}

/**
 * Синтезатор приложения. Всё звучит через output (по умолчанию мастер-шина — опора подавителя эха);
 * каждая нота с высотой пишется в playlog (время — часы AudioContext), чтобы mic.js не принял её за ребёнка.
 */
export function createSynth(ctx, { output = getMaster(ctx), playlog = null } = {}) {
  // лимитер: перекрывающиеся ноты не клипуют
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -6;
  limiter.knee.value = 6;
  limiter.ratio.value = 12;
  limiter.attack.value = 0.003;
  limiter.release.value = 0.15;
  limiter.connect(output);
  const out = ctx.createGain();
  out.gain.value = 0.8;
  out.connect(limiter);
  const pluckCache = new Map();
  // Запущенные и запланированные источники: чтобы шаг, который закрылся (или новая демонстрация), мог оборвать «хвост из будущего».
  // {node, start, gain}: gain — узел, которым гасим уже звучащий источник.
  const live = new Set();
  function track(node, start, gain = null) {
    const rec = { node, start, gain };
    live.add(rec);
    const done = () => live.delete(rec);
    if (typeof node.addEventListener === 'function') node.addEventListener('ended', done); else node.onended = done;
    return rec;
  }
  /**
   * cancel(after): остановить то, что ещё НЕ началось к моменту `after` (start >= after); уже начавшееся не трогаем: хвост колокольчика
   * и последний щипок дозвучат. cancel() без аргумента — жёсткая отмена (выход, «Назад», «Ещё раз»): будущее обрывается,
   * звучащее гасится за 30 мс.
   */
  function cancel(after) {
    const hard = after === undefined;
    const now = ctx.currentTime;
    const from = hard ? now : after;
    for (const rec of [...live]) {
      try {
        if (rec.start >= from) { rec.node.stop(); live.delete(rec); continue; }
        if (!hard) continue;
        if (rec.gain?.gain) {
          const gp = rec.gain.gain;
          gp.cancelScheduledValues?.(now);
          gp.setValueAtTime(Math.max(0.0001, gp.value ?? 0.0001), now);
          gp.linearRampToValueAtTime(0.0001, now + 0.03);
        }
        rec.node.stop(now + 0.04);
      } catch { live.delete(rec); }
    }
  }
  let noiseBuf = null;

  function noise() {
    if (!noiseBuf) {
      const n = Math.floor(ctx.sampleRate * 0.2);
      noiseBuf = ctx.createBuffer(1, n, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
    }
    return noiseBuf;
  }

  function pluckBuffer(midi) {
    if (pluckCache.has(midi)) return pluckCache.get(midi);
    const sr = ctx.sampleRate;
    const data = renderPluck(midiToFreq(midi), sr, PLUCK_SECONDS);
    const buf = ctx.createBuffer(1, data.length, sr);
    buf.getChannelData(0).set(data);
    pluckCache.set(midi, buf);
    return buf;
  }

  function env(g, when, peak, attack, dur) {
    g.gain.setValueAtTime(0.0001, when);
    g.gain.linearRampToValueAtTime(peak, when + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
  }

  function pluck(midi, when, { gain = 0.3, dur = PLUCK_SECONDS } = {}) {
    const src = ctx.createBufferSource();
    src.buffer = pluckBuffer(midi);
    dur = Math.min(dur, src.buffer.duration);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, when);
    g.gain.linearRampToValueAtTime(gain, when + 0.003);
    g.gain.setValueAtTime(gain, when + Math.max(0.05, dur - 0.15));
    g.gain.linearRampToValueAtTime(0.0001, when + dur);
    src.connect(g).connect(out);
    src.start(when);
    src.stop(when + dur + 0.02);
    track(src, when, g);
    playlog?.note(midiToFreq(midi), when, dur);
  }

  /** Готовая запись (музыканты оркестра, audio/band.js): offset — откуда играть, dur — сколько звучит до мягкого конца. */
  function sample(buffer, when, { rate = 1, gain = 0.5, dur = buffer.duration, offset = 0, release = 0.06 } = {}) {
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = rate;
    const g = ctx.createGain(), end = when + dur;
    g.gain.setValueAtTime(gain, when);
    g.gain.setValueAtTime(gain, Math.max(when, end - release));
    g.gain.linearRampToValueAtTime(0.0001, end);
    src.connect(g).connect(out);
    src.start(when, offset);
    src.stop(end + 0.01);
    track(src, when, g);
  }

  function bell(midi, when, { gain = 0.3, dur = 0.7 } = {}) {
    const f = midiToFreq(midi);
    playlog?.note(f, when, dur);
    const g = ctx.createGain();
    env(g, when, gain, 0.008, dur);
    g.connect(out);
    [['triangle', f, 1], ['sine', f * 2, 0.25]].forEach(([type, freq, k]) => {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = freq;
      const gg = ctx.createGain();
      gg.gain.value = k;
      o.connect(gg).connect(g);
      o.start(when);
      o.stop(when + dur + 0.02);
      track(o, when, g);
    });
  }

  function click(when, accent = false) {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.value = accent ? 1500 : 1000;
    playlog?.note(o.frequency.value, when, 0.05);
    const g = ctx.createGain();
    env(g, when, accent ? 0.35 : 0.2, 0.002, 0.05);
    o.connect(g).connect(out);
    o.start(when);
    o.stop(when + 0.07);
    track(o, when, g);
  }

  function clap(when) {
    const s = ctx.createBufferSource();
    s.buffer = noise();
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1500;
    bp.Q.value = 1.2;
    const g = ctx.createGain();
    env(g, when, 0.6, 0.002, 0.08);
    s.connect(bp).connect(g).connect(out);
    s.start(when);
    s.stop(when + 0.1);
    track(s, when, g);
  }

  const CHIMES = {
    success: [72, 76],
    melt: [88, 84, 81, 76],
    oops: [60, 55],
    star: [72, 76, 79, 84],
  };
  const STEP = { success: 0.12, melt: 0.09, oops: 0.18, star: 0.1 };

  function chime(kind, when = ctx.currentTime) {
    const notes = CHIMES[kind] || CHIMES.success;
    notes.forEach((m, i) => bell(m, when + i * STEP[kind], { gain: kind === 'oops' ? 0.18 : 0.25, dur: kind === 'oops' ? 0.6 : 0.8 }));
  }

  function setMasterGain(v) { out.gain.value = Math.min(3, Math.max(0, v)); } // выше 1 — мягкий ограничитель мастер-шины не даст хрипеть

  let whooshBuf = null;
  /** «Вжух»: мягкий космический шорох ≈ 0,9 с. Широкий спектр — подавитель эха выучивает комнату сразу. */
  function whoosh(when = ctx.currentTime, { gain = 1 } = {}) {
    if (!whooshBuf) {
      const data = renderWhoosh(ctx.sampleRate);
      whooshBuf = ctx.createBuffer(1, data.length, ctx.sampleRate);
      whooshBuf.getChannelData(0).set(data);
    }
    const s = ctx.createBufferSource();
    s.buffer = whooshBuf;
    const g = ctx.createGain();
    g.gain.value = gain;
    s.connect(g).connect(out);
    s.start(when);
    track(s, when, g);
    return whooshBuf.duration;
  }

  /**
   * Нота мелодии, которую ведёт приложение («вместе»): колокольчиком и не в регистре ребёнка — если нота попадает
   * в kidRange [lo, hi] (±1 полутон), звучит на октаву выше, чтобы микрофон не спутал её с гитарой.
   */
  function lead(midi, when, { kidRange = null, gain = 0.22, dur = 0.7 } = {}) {
    const m = kidRange ? leadMidi(midi, kidRange) : midi;
    bell(m, when, { gain, dur });
    return m;
  }

  return { pluck, bell, sample, click, clap, chime, whoosh, lead, setMasterGain, cancel };
}
