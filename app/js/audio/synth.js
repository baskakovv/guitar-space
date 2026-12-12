import { midiToFreq } from '../core/notes.js';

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

export function createSynth(ctx) {
  // лимитер: перекрывающиеся ноты не клипуют
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -6;
  limiter.knee.value = 6;
  limiter.ratio.value = 12;
  limiter.attack.value = 0.003;
  limiter.release.value = 0.15;
  limiter.connect(ctx.destination);
  const out = ctx.createGain();
  out.gain.value = 0.8;
  out.connect(limiter);
  const pluckCache = new Map();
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
  }

  function bell(midi, when, { gain = 0.3, dur = 0.7 } = {}) {
    const f = midiToFreq(midi);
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
    });
  }

  function click(when, accent = false) {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.value = accent ? 1500 : 1000;
    const g = ctx.createGain();
    env(g, when, accent ? 0.35 : 0.2, 0.002, 0.05);
    o.connect(g).connect(out);
    o.start(when);
    o.stop(when + 0.07);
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

  function setMasterGain(v) { out.gain.value = Math.min(1, Math.max(0, v)); }

  return { pluck, bell, click, clap, chime, setMasterGain };
}
