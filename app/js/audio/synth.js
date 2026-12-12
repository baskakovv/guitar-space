import { midiToFreq } from '../core/notes.js';

export function createSynth(ctx) {
  const out = ctx.createGain();
  out.gain.value = 0.9;
  out.connect(ctx.destination);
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

  // Karplus–Strong: шум в линии задержки с усредняющим фильтром.
  function pluckBuffer(midi) {
    if (pluckCache.has(midi)) return pluckCache.get(midi);
    const sr = ctx.sampleRate;
    const len = Math.floor(sr * 1.8);
    const buf = ctx.createBuffer(1, len, sr);
    const d = buf.getChannelData(0);
    const period = Math.max(2, Math.round(sr / midiToFreq(midi)));
    const line = new Float32Array(period);
    for (let i = 0; i < period; i++) line[i] = Math.random() * 2 - 1;
    const decay = 0.996;
    let p = 0;
    for (let i = 0; i < len; i++) {
      const cur = line[p];
      d[i] = cur;
      const next = line[(p + 1) % period];
      line[p] = decay * 0.5 * (cur + next);
      p = (p + 1) % period;
    }
    // нормализация, чтобы все ноты были одной громкости
    let peak = 0;
    for (let i = 0; i < len; i++) peak = Math.max(peak, Math.abs(d[i]));
    if (peak > 0) for (let i = 0; i < len; i++) d[i] /= peak;
    pluckCache.set(midi, buf);
    return buf;
  }

  function env(g, when, peak, attack, dur) {
    g.gain.setValueAtTime(0.0001, when);
    g.gain.linearRampToValueAtTime(peak, when + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, when + dur);
  }

  function pluck(midi, when, { gain = 0.6, dur = 1.8 } = {}) {
    const src = ctx.createBufferSource();
    src.buffer = pluckBuffer(midi);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, when);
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

  return { pluck, bell, click, clap, chime };
}
