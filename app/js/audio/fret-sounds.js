// Звуки лада для анимации «Как прижимать струну» (шаг press):
//   ring — палец сразу перед полоской: обычный щипок, как synth.pluck;
//   dull — палец на самой полоске: коротко (~0,15 с) и глухо;
//   buzz — палец далеко от полоски: струна бьётся о лад и дребезжит.
// Сэмплы считаются чистыми функциями (без AudioContext, их проверяют тесты), буфер на «вид звука + нота» — один на контекст.
import { midiToFreq } from '../core/notes.js';
import { renderPluck, PLUCK_SECONDS } from './synth.js';

export const FRET_SOUNDS = ['ring', 'dull', 'buzz'];
const DULL_SECONDS = 0.16, BUZZ_SECONDS = 1.1;
/** Громкость каждого вида (как у synth.pluck — 0,3; глухой короткий звук на слух тише, ему чуть больше). */
const GAIN = { ring: 0.3, dull: 0.4, buzz: 0.3 };

const lowpass = (a, sr, hz) => { const k = 1 - Math.exp((-2 * Math.PI * hz) / sr); let y = 0; for (let i = 0; i < a.length; i++) { y += k * (a[i] - y); a[i] = y; } return a; };
const normalize = (a, peak = 1) => { let m = 0; for (const v of a) m = Math.max(m, Math.abs(v)); if (m > 0) for (let i = 0; i < a.length; i++) a[i] *= peak / m; return a; };

/** Палец лёг на полоску: струна почти не звучит — мягкий «тук» пальца и короткий тёмный отзвук ноты. */
function renderDull(freq, sr) {
  const n = Math.floor(sr * DULL_SECONDS);
  const tone = lowpass(renderPluck(freq, sr, DULL_SECONDS, 0.9), sr, 700); // большие потери в петле — нота гаснет сразу
  const out = new Float32Array(n);
  let thump = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    thump += 0.12 * ((Math.random() * 2 - 1) - thump); // шум, сглаженный до низкого «тука»
    const env = Math.min(1, t / 0.003) * Math.exp(-t / 0.035);
    out[i] = env * (0.8 * tone[i] + 1.6 * thump * Math.exp(-t / 0.012));
  }
  const tail = Math.floor(sr * 0.02); // мягкий конец без щелчка
  for (let i = 0; i < tail; i++) out[n - 1 - i] *= i / tail;
  return normalize(out, 0.9);
}

/**
 * Палец далеко от полоски: струна в размахе задевает лад. Одна сторона колебания упирается в железо (несимметричный срез),
 * в каждом ударе — короткий яркий шорох. Пока размах большой — дребезжит, к концу затихает и почти звенит.
 */
function renderBuzz(freq, sr) {
  const n = Math.floor(sr * BUZZ_SECONDS);
  const x = renderPluck(freq, sr, BUZZ_SECONDS, 0.994);
  const out = new Float32Array(n);
  // где струна встречает лад: половина размаха после первых ударов — дребезг громкий в начале и стихает к ~0,5 с
  let a0 = 0;
  for (let i = Math.floor(sr * 0.02); i < Math.floor(sr * 0.06); i++) a0 = Math.max(a0, Math.abs(x[i]));
  const TH = 0.5 * a0;
  const w = (2 * Math.PI * freq) / sr;
  let prev = 0;
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    let v = x[i];
    if (v < -TH) v = -TH - (-TH - v) * 0.15; // струна ложится на железо: срез одной стороны колебания
    // удар о лад раз в период: узкий всплеск яркого шума, громкий в начале и стихающий к ~0,5 с
    const slap = Math.max(0, Math.cos(w * i)) ** 6;
    const noise = Math.random() * 2 - 1;
    const grit = noise - prev; prev = noise; // «синий» шум — шорох железа
    out[i] = v + 1.1 * a0 * Math.exp(-t / 0.3) * slap * grit;
  }
  return normalize(lowpass(out, sr, 7000), 1);
}

/** Сэмплы звука вида kind для частоты freq: Float32Array в [−1, 1]. */
export function renderFretSound(kind, freq, sampleRate) {
  if (kind === 'ring') return renderPluck(freq, sampleRate, PLUCK_SECONDS);
  if (kind === 'dull') return renderDull(freq, sampleRate);
  if (kind === 'buzz') return renderBuzz(freq, sampleRate);
  throw new Error(`Нет такого звука лада: ${kind}`);
}

const buffers = new WeakMap(); // ctx → Map('kind:midi' → AudioBuffer)
function bufferFor(ctx, kind, midi) {
  if (!FRET_SOUNDS.includes(kind)) throw new Error(`Нет такого звука лада: ${kind}`);
  let m = buffers.get(ctx);
  if (!m) buffers.set(ctx, (m = new Map()));
  const key = `${kind}:${midi}`;
  if (!m.has(key)) {
    const data = renderFretSound(kind, midiToFreq(midi), ctx.sampleRate);
    const buf = ctx.createBuffer(1, data.length, ctx.sampleRate);
    buf.getChannelData(0).set(data);
    m.set(key, buf);
  }
  return m.get(key);
}

/**
 * Сыграть звук лада: kind ∈ ring|dull|buzz, нота midi, в момент t (часы AudioContext) — в узел out.
 * Возвращает {duration, stop(at?)}: stop гасит звук за 30 мс (уход со шага, «Ещё раз»).
 */
export function playFretSound(ctx, out, kind, midi, t = ctx.currentTime) {
  const buf = bufferFor(ctx, kind, midi);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const g = ctx.createGain(), peak = GAIN[kind], end = t + buf.duration;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(peak, t + 0.003);
  g.gain.setValueAtTime(peak, Math.max(t + 0.004, end - 0.12));
  g.gain.linearRampToValueAtTime(0.0001, end);
  src.connect(g);
  g.connect(out);
  src.start(t);
  src.stop(end + 0.02);
  return {
    duration: buf.duration,
    stop(at = ctx.currentTime) {
      try {
        g.gain.cancelScheduledValues?.(at);
        g.gain.setValueAtTime(Math.max(0.0001, g.gain.value ?? peak), at);
        g.gain.linearRampToValueAtTime(0.0001, at + 0.03);
        src.stop(at + 0.04);
      } catch { /* уже отзвучал */ }
    },
  };
}
